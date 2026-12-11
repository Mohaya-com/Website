import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario } from "./helpers";

const v = async (raw: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>, n: string) =>
  (await raw("select id from public.villas where compound_id = $1 and number = $2", [IDS.compound, n])).rows[0]!.id as string;

describe("data retention", () => {
  it("deletes old finished visits and notifications, erases stale identity data, keeps what is current", async () => {
    await scenario(async (_step, raw) => {
      await raw("delete from public.access_visits");
      const villa = await v(raw, "12");
      const visit = (name: string, daysAgo: number, inside = false) => raw(
        `insert into public.access_visits (compound_id, villa_id, kind, visitor_name, checked_in_by, checked_in_at, status, checked_out_at, checked_out_by)
         values ($1, $2, 'visitor', $3, $4, now() - make_interval(days => $5), $6, $7, $8) returning id`,
        [IDS.compound, villa, name, IDS.guard, daysAgo, inside ? "inside" : "exited",
         inside ? null : new Date(Date.now() - daysAgo * 86_400_000 + 3_600_000).toISOString(), inside ? null : IDS.guard]);
      await visit("Old Visitor", 400);
      await visit("Recent Visitor", 10);
      await visit("Old But Inside", 400, true);
      const n = await raw(`insert into public.notifications (compound_id, recipient_id, event, dedupe_key, created_at)
        values ($1, $2, 'visitor_arrived', 'retention-old', now() - interval '120 days'), ($1, $2, 'visitor_arrived', 'retention-new', now()) returning id`, [IDS.compound, IDS.resident12]);
      expect(n.rows).toHaveLength(2);
      const w = await raw(`insert into public.visitor_profiles (compound_id, full_name, id_hmac, id_last4, id_expiry, mobile, is_delivery_worker, last_visit_at)
        values ($1, 'Stale Worker Sample', repeat('a', 64), '1111', '2030-01-01', '+966500000777', true, now() - interval '200 days'),
               ($1, 'Fresh Worker Sample', repeat('b', 64), '2222', '2030-01-01', null, true, now() - interval '5 days') returning id, full_name`, [IDS.compound]);

      const res = (await raw("select app.apply_retention() r")).rows[0]!.r as { visits: number; identities_erased: number; notifications: number }[];
      expect(res[0]).toMatchObject({ visits: 1, notifications: 1 });
      expect(res[0]!.identities_erased).toBeGreaterThanOrEqual(1);

      const names = (await raw("select visitor_name from public.access_visits order by visitor_name")).rows.map((r) => r.visitor_name);
      expect(names).toEqual(["Old But Inside", "Recent Visitor"]);
      const workers = (await raw("select full_name, id_hmac, id_last4, mobile from public.visitor_profiles where id = any($1::uuid[]) order by full_name",
        [w.rows.map((r) => r.id)])).rows;
      expect(workers).toEqual([
        { full_name: "Fresh Worker Sample", id_hmac: "b".repeat(64), id_last4: "2222", mobile: null },
        { full_name: "Stale Worker Sample", id_hmac: null, id_last4: null, mobile: null },
      ]);
      expect((await raw("select count(*)::int c from public.notifications where id = any($1::uuid[])", [n.rows.map((r) => r.id)])).rows[0]!.c).toBe(1);
      const audit = (await raw("select details from public.audit_logs where action = 'retention.applied' order by seq desc limit 1")).rows[0]!.details;
      expect(audit).toMatchObject({ visits: 1, notifications: 1 });
      expect(JSON.stringify(audit)).not.toMatch(/Sample|Visitor|\+966/);
    });
  });

  it("follows the admin's retention setting", async () => {
    await scenario(async (step, raw) => {
      await raw("delete from public.access_visits");
      const villa = await v(raw, "27");
      await raw(`insert into public.access_visits (compound_id, villa_id, kind, visitor_name, checked_in_by, checked_in_at, status, checked_out_at, checked_out_by)
        values ($1, $2, 'visitor', 'Forty Days Ago', $3, now() - interval '40 days', 'exited', now() - interval '40 days' + interval '1 hour', $3)`, [IDS.compound, villa, IDS.guard]);
      await raw("select app.apply_retention()");
      expect((await raw("select count(*)::int c from public.access_visits")).rows[0]!.c).toBe(1);
      await step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.update_setting($1, 'retention.days', $2::jsonb)",
        [IDS.compound, JSON.stringify({ visits: 30, identity_after_last_visit: 90, notifications: 90 })]));
      await raw("select app.apply_retention()");
      expect((await raw("select count(*)::int c from public.access_visits")).rows[0]!.c).toBe(0);
    });
  });

  it("can't be called by app users", async () => {
    for (const who of [{ id: IDS.admin, aal: "aal2" as const }, "anon" as const]) {
      await as(who, (q) => expectPgError(q("select app.apply_retention()"), /permission denied/));
    }
  });
});
