import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario } from "./helpers";

const insideDelivery = async (raw: (s: string, p?: unknown[]) => Promise<{ rows: { id: string }[] }>) =>
  (await raw("select a.id from public.access_visits a join public.villas v on v.id = a.villa_id where v.number = '12' and a.status = 'inside'")).rows[0]!.id;

describe("dashboards", () => {
  it("resident sees own villa's active delivery with first name only", async () => {
    const d = await as({ id: IDS.resident12 }, async (q) => (await q("select public.resident_dashboard() d")).rows[0].d);
    expect(d.active_deliveries).toHaveLength(1);
    expect(d.active_deliveries[0].visitor_name).toBe("أحمد");
    const other = await as({ id: IDS.resident27 }, async (q) => (await q("select public.resident_dashboard() d")).rows[0].d);
    expect(other.active_deliveries).toHaveLength(0);
  });

  it("guard dashboard lists people inside with thresholds; residents are refused", async () => {
    const d = await as({ id: IDS.guard }, async (q) => (await q("select public.guard_dashboard($1) d", [IDS.compound])).rows[0].d);
    expect(d.inside).toHaveLength(1);
    expect(d.inside[0]).toMatchObject({ kind: "delivery", villa_number: "12", warning: 15, escalation: 25 });
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select public.guard_dashboard($1)", [IDS.compound]), /FORBIDDEN/));
  });

  it("admin KPIs require MFA", async () => {
    const d = await as({ id: IDS.admin, aal: "aal2" }, async (q) => (await q("select public.admin_dashboard($1) d", [IDS.compound])).rows[0].d);
    expect(d).toMatchObject({ total_villas: 120, registered_villas: 3, pending_registrations: 1, inside_now: 1 });
    expect(d.pending_list[0]).toMatchObject({ villa_number: "45" });
    await as({ id: IDS.admin, aal: "aal1" }, (q) => expectPgError(q("select public.admin_dashboard($1)", [IDS.compound]), /FORBIDDEN/));
    await as({ id: IDS.guard }, (q) => expectPgError(q("select public.admin_dashboard($1)", [IDS.compound]), /FORBIDDEN/));
  });
});

describe("delivery confirmation", () => {
  it("resident confirms receipt once; guards are notified; worker stays inside", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      await step({ id: IDS.resident12 }, (q) => q("select public.respond_to_delivery($1, 'received')", [id]));
      expect((await raw("select status from public.access_visits where id = $1", [id])).rows[0].status).toBe("inside");
      expect((await raw("select count(*)::int c from public.notifications where event = 'delivery_received'")).rows[0].c).toBe(2);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.respond_to_delivery($1, 'not_mine')", [id])), /ALREADY_RESPONDED/);
    });
  });

  it("'not mine' creates a security alert", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      await step({ id: IDS.resident12 }, (q) => q("select public.respond_to_delivery($1, 'not_mine')", [id]));
      expect((await raw("select kind from public.security_alerts where visit_id = $1", [id])).rows).toEqual([{ kind: "delivery_rejected" }]);
    });
  });

  it("another villa's resident cannot respond", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      await expectPgError(step({ id: IDS.resident27 }, (q) => q("select public.respond_to_delivery($1, 'received')", [id])), /NOT_FOUND/);
    });
  });
});

describe("check-out", () => {
  it("guard checks out in one call: exit time, duration, resident notified, missing confirmation flagged", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      const r = (await step({ id: IDS.guard }, (q) => q("select public.check_out_visit($1) r", [id]))) as { rows: { r: Record<string, unknown> }[] };
      expect(r.rows[0]!.r).toMatchObject({ missing_confirmation: true });
      expect(r.rows[0]!.r.duration_minutes).toBeGreaterThanOrEqual(11);
      const v = (await raw("select status, checked_out_by from public.access_visits where id = $1", [id])).rows[0];
      expect(v).toEqual({ status: "exited", checked_out_by: IDS.guard });
      expect((await raw("select count(*)::int c from public.notifications where recipient_id = $1 and event = 'delivery_exited'", [IDS.resident12])).rows[0].c).toBe(1);
      expect((await raw("select kind from public.security_alerts where visit_id = $1", [id])).rows).toEqual([{ kind: "missing_confirmation" }]);
      // Duplicate check-out is refused
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_out_visit($1)", [id])), /ALREADY_CHECKED_OUT/);
    });
  });

  it("no missing-confirmation flag when the resident confirmed first", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      await step({ id: IDS.resident12 }, (q) => q("select public.respond_to_delivery($1, 'received')", [id]));
      await step({ id: IDS.guard }, (q) => q("select public.check_out_visit($1)", [id]));
      expect((await raw("select missing_confirmation from public.access_visits where id = $1", [id])).rows[0].missing_confirmation).toBe(false);
    });
  });

  it("residents cannot check visitors out", async () => {
    await scenario(async (step, raw) => {
      const id = await insideDelivery(raw);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.check_out_visit($1)", [id])), /NOT_FOUND/);
    });
  });
});
