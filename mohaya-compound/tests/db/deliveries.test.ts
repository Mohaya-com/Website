import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario } from "./helpers";

const W = { inside: "20000000-0000-4000-8000-000000000001", rahul: "20000000-0000-4000-8000-000000000002", mohammed: "20000000-0000-4000-8000-000000000003" };
const HMAC = "a".repeat(64);
const one = <T = Record<string, unknown>>(r: { rows: { d: T }[] }) => r.rows[0]!.d;

describe("worker search", () => {
  it("recent workers by default, name search, inside flag, no identity numbers", async () => {
    const recent = await as({ id: IDS.guard }, async (q) => one<Record<string, unknown>[]>(await q("select public.search_delivery_workers($1, '') d", [IDS.compound])));
    expect(recent.map((w) => w.id)).toEqual([W.inside, W.mohammed, W.rahul]);
    expect(recent[0]).toMatchObject({ inside: true, id_last4: "0001", last_villa: "12" });
    expect(Object.keys(recent[0]!)).not.toContain("id_hmac");
    const found = await as({ id: IDS.guard }, async (q) => one<unknown[]>(await q("select public.search_delivery_workers($1, 'rahul') d", [IDS.compound])));
    expect(found).toHaveLength(1);
    const none = await as({ id: IDS.guard }, async (q) => one<unknown[]>(await q("select public.search_delivery_workers($1, '%') d", [IDS.compound])));
    expect(none.length).toBeGreaterThan(0); // wildcard chars are stripped, not interpreted
  });

  it("residents and anon cannot search", async () => {
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select public.search_delivery_workers($1, '')", [IDS.compound]), /FORBIDDEN/));
    await as("anon", (q) => expectPgError(q("select public.search_delivery_workers($1, '')", [IDS.compound]), /permission denied/));
  });

  it("villa directory marks villas with an active resident", async () => {
    const v = await as({ id: IDS.guard }, async (q) => one<{ number: string; has_resident: boolean }[]>(await q("select public.villa_directory($1) d", [IDS.compound])));
    expect(v).toHaveLength(120);
    expect(v[0]!.number).toBe("1");
    expect(v.find((x) => x.number === "12")?.has_resident).toBe(true);
    expect(v.find((x) => x.number === "60")?.has_resident).toBe(false); // suspended
    expect(v.find((x) => x.number === "45")?.has_resident).toBe(false); // pending
  });
});

describe("delivery worker creation", () => {
  it("creates a name-only worker; identity is refused while capture is disabled", async () => {
    await scenario(async (step) => {
      const w = one<{ id: string; full_name: string }>(await step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'سالم عامل تجريبي') d", [IDS.compound])) as never);
      expect(w.full_name).toBe("سالم عامل تجريبي");
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'Test Worker', $2, null, '1234')", [IDS.compound, HMAC])), /IDENTITY_CAPTURE_DISABLED/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'ab')", [IDS.compound])), /NAME_TOO_SHORT/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.create_delivery_worker($1, 'Resident Attempt')", [IDS.compound])), /FORBIDDEN/);
    });
  });

  it("with capture enabled, the same identity returns the existing profile (no duplicates)", async () => {
    await scenario(async (step, raw) => {
      await raw("update public.system_settings set value = 'true' where key = 'identity.capture_enabled'");
      const a = one<{ id: string }>(await step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'Test Worker One', $2, 'v1:x:y', '4321') d", [IDS.compound, HMAC])) as never);
      const b = one<{ id: string }>(await step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'Different Name', $2, 'v1:x:y', '4321') d", [IDS.compound, HMAC])) as never);
      expect(b.id).toBe(a.id);
      // Optional mobile: stored on the profile, never returned in the guard-facing JSON.
      const c = one<Record<string, unknown>>(await step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'Test Worker One', $2, 'v1:x:y', '4321', null, '+966550000009') d", [IDS.compound, HMAC])) as never);
      expect(c.id).toBe(a.id);
      expect(c).not.toHaveProperty("mobile");
      const stored = await raw("select mobile from public.visitor_profiles where id = $1", [a.id]);
      expect((stored as { rows: { mobile: string }[] }).rows[0]!.mobile).toBe("+966550000009");
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.create_delivery_worker($1, 'Test Worker Two', null, null, null, null, '0550')", [IDS.compound])), /INVALID_MOBILE/);
      const found = one<{ id: string } | null>(await step({ id: IDS.guard }, (q) => q("select public.find_worker_by_identity($1, $2) d", [IDS.compound, HMAC])) as never);
      expect(found?.id).toBe(a.id);
      const missing = one<unknown>(await step({ id: IDS.guard }, (q) => q("select public.find_worker_by_identity($1, $2) d", [IDS.compound, "b".repeat(64)])) as never);
      expect(missing).toBeNull();
    });
  });
});

describe("delivery check-in", () => {
  it("checks in, notifies the villa's resident, records guard and time, audits", async () => {
    await scenario(async (step, raw) => {
      const r = one<{ visit_id: string; villa_number: string; residents_notified: number }>(
        await step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '27', gen_random_uuid()) d", [IDS.compound, W.rahul])) as never);
      expect(r).toMatchObject({ villa_number: "27", residents_notified: 1 });
      const v = (await raw("select kind, status, checked_in_by, visitor_name from public.access_visits where id = $1", [r.visit_id])).rows[0];
      expect(v).toMatchObject({ kind: "delivery", status: "inside", checked_in_by: IDS.guard, visitor_name: "Rahul Delivery Test" });
      const n = (await raw("select recipient_id, params from public.notifications where dedupe_key = $1", ["delivery-entered:" + r.visit_id])).rows;
      expect(n).toEqual([{ recipient_id: IDS.resident27, params: { villa: "27", name: "Rahul" } }]);
      expect((await raw("select count(*)::int c from public.audit_logs where action = 'delivery.checked_in' and entity_id = $1", [r.visit_id])).rows[0].c).toBe(1);
    });
  });

  it("is idempotent per client request id (double tap / retry creates one visit)", async () => {
    await scenario(async (step, raw) => {
      const req = "30000000-0000-4000-8000-000000000001";
      const a = one<{ visit_id: string }>(await step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '27', $3) d", [IDS.compound, W.rahul, req])) as never);
      const b = one<{ visit_id: string }>(await step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '27', $3) d", [IDS.compound, W.rahul, req])) as never);
      expect(b.visit_id).toBe(a.visit_id);
      expect((await raw("select count(*)::int c from public.access_visits where visitor_profile_id = $1 and status = 'inside'", [W.rahul])).rows[0].c).toBe(1);
    });
  });

  it("refuses a worker already inside, an unknown villa, and non-guards", async () => {
    await scenario(async (step) => {
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '27')", [IDS.compound, W.inside])), /ALREADY_INSIDE/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '999')", [IDS.compound, W.rahul])), /VILLA_NOT_FOUND/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.check_in_delivery($1, $2, '12')", [IDS.compound, W.rahul])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.check_in_delivery($1, $2, '12')", [IDS.compound, W.rahul])), /FORBIDDEN/);
    });
  });

  it("a villa without an active resident gets no notification but the visit is recorded", async () => {
    await scenario(async (step) => {
      const r = one<{ residents_notified: number }>(await step({ id: IDS.guard }, (q) => q("select public.check_in_delivery($1, $2, '60') d", [IDS.compound, W.rahul])) as never);
      expect(r.residents_notified).toBe(0);
    });
  });
});

describe("resident delivery history", () => {
  it("shows only the resident's villa, first names only", async () => {
    const rows12 = await as({ id: IDS.resident12 }, async (q) => one<{ visitor_name: string }[]>(await q("select public.resident_deliveries() d")));
    expect(rows12).toHaveLength(1);
    expect(rows12[0]!.visitor_name).toBe("أحمد");
    const rows27 = await as({ id: IDS.resident27 }, async (q) => one<{ duration_minutes: number }[]>(await q("select public.resident_deliveries() d")));
    expect(rows27).toHaveLength(1);
    expect(rows27[0]!.duration_minutes).toBe(11);
    await as({ id: IDS.guard }, (q) => expectPgError(q("select public.resident_deliveries()"), /FORBIDDEN/));
    await as({ id: IDS.suspended60 }, (q) => expectPgError(q("select public.resident_deliveries()"), /FORBIDDEN/));
  });
});

describe("overdue sweep", () => {
  it("flags visits past escalation once, alerts guards, and is service-only", async () => {
    await scenario(async (step, raw) => {
      await raw("update public.access_visits set checked_in_at = now() - interval '40 minutes' where status = 'inside'");
      const n = (await step("service", (q) => q("select public.sweep_overdue_visits() n")) as { rows: { n: number }[] }).rows[0]!.n;
      expect(n).toBe(1);
      const again = (await step("service", (q) => q("select public.sweep_overdue_visits() n")) as { rows: { n: number }[] }).rows[0]!.n;
      expect(again).toBe(0);
      expect((await raw("select count(*)::int c from public.security_alerts where kind = 'visit_overdue'")).rows[0].c).toBe(1);
      expect((await raw("select count(*)::int c from public.notifications where event = 'visit_overdue'")).rows[0].c).toBe(2);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.sweep_overdue_visits()")), /permission denied/);
    });
  });
});
