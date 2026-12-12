import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario, type Q, type Who } from "./helpers";

const ADMIN: Who = { id: IDS.admin, aal: "aal2" };
const d = async <T>(p: Promise<unknown>) => ((await p) as { rows: { d: T }[] }).rows[0]!.d;
// Riyadh "today" as a date string
const today = async (raw: Q) => (await raw("select (now() at time zone 'Asia/Riyadh')::date::text t")).rows[0].t as string;

async function visit(raw: Q, villa: string, name: string, minsAgo: number, stayed: number | null) {
  const v = (await raw("select id from public.villas where compound_id = $1 and number = $2", [IDS.compound, villa])).rows[0].id;
  await raw(`insert into public.access_visits (compound_id, villa_id, kind, visitor_name, checked_in_by, checked_in_at, status, checked_out_at, checked_out_by)
    values ($1, $2, 'visitor', $3, $4, now() - make_interval(mins => $5), $6, $7, $8)`,
    [IDS.compound, v, name, IDS.guard, minsAgo, stayed === null ? "inside" : "exited",
     stayed === null ? null : new Date(Date.now() - (minsAgo - stayed) * 60_000).toISOString(), stayed === null ? null : IDS.guard]);
}

describe("admin reports", () => {
  it("are admin + MFA only", async () => {
    await scenario(async (step, raw) => {
      const t = await today(raw);
      await expectPgError(step({ id: IDS.admin, aal: "aal1" }, (q) => q("select public.admin_report($1, $2, $2)", [IDS.compound, t])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.admin_visits($1, $2, $2)", [IDS.compound, t])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.admin_export($1, 'visits', $2, $2)", [IDS.compound, t])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.admin_audit($1, $2, $2)", [IDS.compound, t])), /FORBIDDEN/);
    });
    await as("anon", (q) => expectPgError(q("select public.admin_report($1, current_date, current_date)", [IDS.compound]), /permission denied/));
  });

  it("validates date ranges", async () => {
    await scenario((step) => expectPgError(step(ADMIN, (q) => q("select public.admin_report($1, '2026-02-01', '2026-01-01')", [IDS.compound])), /INVALID_RANGE/));
    await scenario((step) => expectPgError(step(ADMIN, (q) => q("select public.admin_report($1, '2024-01-01', '2026-01-01')", [IDS.compound])), /RANGE_TOO_LONG/));
  });

  it("report KPIs, daily series and hourly pattern", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.access_visits");
      await visit(raw, "12", "Report Visitor A", 120, 60);
      await visit(raw, "12", "Report Visitor B", 90, null);
      await visit(raw, "27", "Report Visitor C", 60 * 10, 60 * 9); // 9 hours: over the 8 h escalation
      const t = await today(raw);
      const rep = await d<{ kpis: Record<string, number>; daily: { day: string; visitor: number }[]; hourly: number[]; top_villas: { villa: string; count: number }[] }>(
        step(ADMIN, (q) => q("select public.admin_report($1, ($2::date - 6), $2::date) d", [IDS.compound, t])));
      expect(rep.kpis.visitors).toBe(3);
      expect(rep.kpis.overdue).toBe(1);
      expect(rep.daily).toHaveLength(7);
      expect(rep.daily.reduce((s, x) => s + x.visitor, 0)).toBe(3);
      expect(rep.hourly).toHaveLength(24);
      expect(rep.hourly.reduce((s, x) => s + x, 0)).toBe(3);
      expect(rep.top_villas[0]).toEqual({ villa: "12", count: 2 });
      expect(JSON.stringify(rep)).not.toMatch(/\+966|05\d{8}/);
    });
  });

  it("visit log: filters, search, pagination", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.access_visits");
      for (let i = 0; i < 5; i++) await visit(raw, "12", `Paged Visitor ${i}`, 30 + i, i === 0 ? null : 10);
      await visit(raw, "27", "Other Villa Guest", 50, 20);
      const t = await today(raw);
      const call = (args: unknown[]) => d<{ total: number; items: { visitor_name: string; villa_number: string; status: string }[] }>(
        step(ADMIN, (q) => q("select public.admin_visits($1, $2, $2, $3::public.visit_kind[], $4, $5, $6, $7) d", [IDS.compound, t, ...args])));
      expect((await call([null, null, null, 25, 0])).total).toBe(6);
      expect((await call([null, "inside", null, 25, 0])).total).toBe(1);
      const byVilla = await call([["visitor", "maintenance"], null, "27", 25, 0]);
      expect(byVilla.items.map((x) => x.visitor_name)).toEqual(["Other Villa Guest"]);
      expect((await call([null, null, "paged", 25, 0])).total).toBe(5);
      const page2 = await call([null, null, null, 4, 4]);
      expect(page2.items).toHaveLength(2);
      expect(page2.total).toBe(6);
      await expectPgError(call([null, "bogus", null, 25, 0]), /INVALID_FILTER/);
    });
  });

  it("export is audited, capped and never includes contact or identity data", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.access_visits");
      await visit(raw, "12", "Export Visitor", 40, 15);
      const t = await today(raw);
      const out = await d<{ rows: Record<string, unknown>[]; truncated: boolean }>(
        step(ADMIN, (q) => q("select public.admin_export($1, 'visits', $2, $2, '{\"kinds\":\"visitor,maintenance\"}') d", [IDS.compound, t])));
      expect(out.rows).toHaveLength(1);
      expect(Object.keys(out.rows[0]!).sort()).toEqual(
        ["checked_in_at", "checked_out_at", "delivery_response", "guard", "kind", "minutes", "overdue", "status", "villa", "visitor_name"]);
      expect(out.truncated).toBe(false);
      const audit = (await raw("select actor_id, details from public.audit_logs where action = 'report.export' order by seq desc limit 1")).rows[0];
      expect(audit.actor_id).toBe(IDS.admin);
      expect(audit.details).toMatchObject({ dataset: "visits", rows: 1 });
      for (const ds of ["maintenance", "alerts", "audit"]) {
        await step(ADMIN, (q) => q("select public.admin_export($1, $2, $3, $3) d", [IDS.compound, ds, t]));
      }
      await expectPgError(step(ADMIN, (q) => q("select public.admin_export($1, 'profiles', $2, $2)", [IDS.compound, t])), /INVALID_DATASET/);
    });
  });

  it("audit viewer hides identity-related details; integrity check", async () => {
    await scenario(async (step, raw) => {
      await raw("select app.audit($1, 'test.event', 'test', null, '{\"villa\":\"12\",\"national_id\":\"1000000008\",\"mobile\":\"0500000000\"}')", [IDS.compound]);
      const t = await today(raw);
      const page = await d<{ items: { action: string; details: Record<string, unknown> }[] }>(
        step(ADMIN, (q) => q("select public.admin_audit($1, $2, $2, 'test') d", [IDS.compound, t])));
      expect(page.items[0]!.details).toEqual({ villa: "12" });
      const integ = await d<{ broken_at: number | null }>(step(ADMIN, (q) => q("select public.admin_audit_integrity($1) d", [IDS.compound])));
      expect(integ.broken_at).toBeNull();
      await expectPgError(step(ADMIN, (q) => q("select public.admin_audit($1, $2, $2, 'Bad Area!')", [IDS.compound, t])), /INVALID_FILTER/);
    });
  });

  it("alerts list with open count", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.security_alerts");
      const v = (await raw("select id from public.villas where compound_id = $1 and number = '12'", [IDS.compound])).rows[0].id;
      await raw("insert into public.security_alerts (compound_id, kind, villa_id) values ($1, 'other', $2), ($1, 'invalid_pass', $2)", [IDS.compound, v]);
      await raw("update public.security_alerts set status = 'resolved', resolved_at = now() where kind = 'other'");
      const t = await today(raw);
      const all = await d<{ total: number; open: number; items: { villa_number: string }[] }>(step(ADMIN, (q) => q("select public.admin_alerts($1, $2, $2) d", [IDS.compound, t])));
      expect(all).toMatchObject({ total: 2, open: 1 });
      const open = await d<{ total: number }>(step(ADMIN, (q) => q("select public.admin_alerts($1, $2, $2, 'open') d", [IDS.compound, t])));
      expect(open.total).toBe(1);
    });
  });
});
