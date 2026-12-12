import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS, scenario, type Who } from "./helpers";

const ADMIN: Who = { id: IDS.admin, aal: "aal2" };
const d = async <T>(p: Promise<unknown>) => ((await p) as { rows: { d: T }[] }).rows[0]!.d;

describe("admin management", () => {
  it("every management function is admin + MFA only", async () => {
    const calls: [string, unknown[]][] = [
      ["select public.admin_villas($1)", [IDS.compound]],
      ["select public.add_villas($1, array['999'])", [IDS.compound]],
      ["select public.admin_residents($1)", [IDS.compound]],
      ["select public.admin_registrations($1)", [IDS.compound]],
      ["select public.admin_staff($1)", [IDS.compound]],
      ["select public.admin_settings($1)", [IDS.compound]],
      ["select public.update_setting($1, 'invitation.max_validity_hours', '12')", [IDS.compound]],
    ];
    for (const [sql, args] of calls) {
      for (const who of [{ id: IDS.admin, aal: "aal1" as const }, { id: IDS.guard, aal: "aal2" as const }, { id: IDS.resident12, aal: "aal2" as const }]) {
        await scenario((step) => expectPgError(step(who, (q) => q(sql, args)), /FORBIDDEN/));
      }
      await as("anon", (q) => expectPgError(q(sql, args), /permission denied/));
    }
  });

  it("villas: counts, filters, search, add and deactivate rules", async () => {
    await scenario(async (step, raw) => {
      const all = await d<{ total: number; counts: Record<string, number>; items: { number: string; resident_name: string | null; pending_request: boolean }[] }>(
        step(ADMIN, (q) => q("select public.admin_villas($1, null, null, 200, 0) d", [IDS.compound])));
      expect(all.counts.all).toBe(120);
      expect(all.items).toHaveLength(100); // page size is capped
      expect(all.items.slice(0, 3).map((v) => v.number)).toEqual(["1", "2", "3"]); // numeric order
      expect(all.counts.pending).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(all)).not.toMatch(/national|hmac|cipher/);

      const v12 = await d<{ items: { number: string; resident_name: string }[] }>(step(ADMIN, (q) => q("select public.admin_villas($1, 'occupied', '12') d", [IDS.compound])));
      expect(v12.items[0]).toMatchObject({ number: "12" });
      expect(v12.items[0]!.resident_name).toBeTruthy();
      const pend = await d<{ items: { number: string }[] }>(step(ADMIN, (q) => q("select public.admin_villas($1, 'pending') d", [IDS.compound])));
      expect(pend.items.map((v) => v.number)).toContain("45");

      const added = await d<{ added: number; skipped: string[] }>(step(ADMIN, (q) => q("select public.add_villas($1, array['121','122',' 12 ','a-1']) d", [IDS.compound])));
      expect(added).toEqual({ added: 3, skipped: ["12"] });
      await expectPgError(step(ADMIN, (q) => q("select public.add_villas($1, array['bad villa'])", [IDS.compound])), /INVALID_VILLA_NUMBERS/);

      const id = async (n: string) => (await raw("select id from public.villas where compound_id = $1 and number = $2", [IDS.compound, n])).rows[0].id as string;
      const [i12, i45, i121] = [await id("12"), await id("45"), await id("121")];
      await expectPgError(step(ADMIN, (q) => q("select public.set_villa_active($1, false)", [i12])), /VILLA_HAS_RESIDENT/);
      await expectPgError(step(ADMIN, (q) => q("select public.set_villa_active($1, false)", [i45])), /VILLA_HAS_RESIDENT/); // pending request
      await step(ADMIN, (q) => q("select public.set_villa_active($1, false)", [i121]));
      expect((await raw("select is_active from public.villas where number = '121'")).rows[0].is_active).toBe(false);
      const audit = await raw("select action from public.audit_logs where action like 'villa.%' order by seq");
      expect(audit.rows.map((r) => r.action)).toEqual(["villa.added", "villa.deactivated"]);
    });
  });

  it("residents: list, search and suspend with a required reason", async () => {
    await scenario(async (step, raw) => {
      const list = await d<{ total: number; items: { profile_id: string; villa_number: string; status: string; id_last4: string | null }[] }>(
        step(ADMIN, (q) => q("select public.admin_residents($1) d", [IDS.compound])));
      expect(list.total).toBeGreaterThanOrEqual(3);
      expect(list.items.some((r) => r.profile_id === IDS.pending45)).toBe(false); // pending accounts are in the registration center
      expect(JSON.stringify(list)).not.toMatch(/hmac|cipher|sort_n/);
      const susp = await d<{ items: { profile_id: string }[] }>(step(ADMIN, (q) => q("select public.admin_residents($1, 'suspended') d", [IDS.compound])));
      expect(susp.items.map((r) => r.profile_id)).toEqual([IDS.suspended60]);
      const byVilla = await d<{ items: { profile_id: string }[] }>(step(ADMIN, (q) => q("select public.admin_residents($1, null, '27') d", [IDS.compound])));
      expect(byVilla.items.map((r) => r.profile_id)).toEqual([IDS.resident27]);

      await expectPgError(step(ADMIN, (q) => q("select public.set_account_status($1, 'suspended', '')", [IDS.resident27])), /REASON_REQUIRED/);
      await step(ADMIN, (q) => q("select public.set_account_status($1, 'suspended', 'Synthetic test reason')", [IDS.resident27]));
      const p = (await raw("select status, status_reason from public.profiles where id = $1", [IDS.resident27])).rows[0];
      expect(p).toEqual({ status: "suspended", status_reason: "Synthetic test reason" });
      // a pending applicant cannot be activated around the approval center
      await expectPgError(step(ADMIN, (q) => q("select public.set_account_status($1, 'active', null)", [IDS.pending45])), /FORBIDDEN|INVALID_STATUS/);
    });
  });

  it("registration center: pending list with villa conflict flag, review history", async () => {
    await scenario(async (step, raw) => {
      const pend = await d<{ total: number; pending: number; items: { id: string; villa_number: string; villa_taken: boolean; id_last4: string | null }[] }>(
        step(ADMIN, (q) => q("select public.admin_registrations($1, 'pending') d", [IDS.compound])));
      expect(pend.pending).toBe(pend.total);
      const r45 = pend.items.find((r) => r.villa_number === "45")!;
      expect(r45.villa_taken).toBe(false);
      expect(JSON.stringify(pend)).not.toMatch(/hmac|cipher|national_id"/);

      // a second applicant for an occupied villa is flagged
      const v12 = (await raw("select id from public.villas where number = '12'")).rows[0].id;
      await raw("update public.resident_registration_requests set villa_id = $1 where id = $2", [v12, r45.id]);
      const flagged = await d<{ items: { id: string; villa_taken: boolean }[] }>(step(ADMIN, (q) => q("select public.admin_registrations($1) d", [IDS.compound])));
      expect(flagged.items.find((r) => r.id === r45.id)!.villa_taken).toBe(true);
      await expectPgError(step(ADMIN, (q) => q("select public.review_registration($1, true)", [r45.id])), /VILLA_ALREADY_REGISTERED/);
      await step(ADMIN, (q) => q("select public.review_registration($1, false, 'Synthetic: villa already registered')", [r45.id]));
      const rej = await d<{ items: { id: string; reviewer_name: string; review_note: string }[] }>(
        step(ADMIN, (q) => q("select public.admin_registrations($1, 'rejected') d", [IDS.compound])));
      expect(rej.items[0]).toMatchObject({ id: r45.id, review_note: "Synthetic: villa already registered" });
      expect(rej.items[0]!.reviewer_name).toBeTruthy();
    });
  });

  it("staff list marks the caller and staff can be suspended but not self", async () => {
    await scenario(async (step) => {
      const staff = await d<{ profile_id: string; role: string; is_self: boolean }[]>(step(ADMIN, (q) => q("select public.admin_staff($1) d", [IDS.compound])));
      expect(staff.find((s) => s.profile_id === IDS.admin)).toMatchObject({ role: "ADMIN", is_self: true });
      expect(staff.find((s) => s.profile_id === IDS.guard)).toMatchObject({ role: "SECURITY_GUARD", is_self: false });
      expect(staff.every((s) => s.role !== "RESIDENT")).toBe(true);
      await step(ADMIN, (q) => q("select public.set_account_status($1, 'suspended', 'Synthetic: left the company')", [IDS.guardNight]));
      await expectPgError(step(ADMIN, (q) => q("select public.set_account_status($1, 'suspended', 'x x x')", [IDS.admin])), /CANNOT_CHANGE_SELF/);
    });
  });

  it("settings: validated writes, operator-only keys locked, audited", async () => {
    await scenario(async (step, raw) => {
      const s = await d<Record<string, unknown>>(step(ADMIN, (q) => q("select public.admin_settings($1) d", [IDS.compound])));
      expect(s["identity.capture_enabled"]).toBe(false);
      expect(s["security.require_admin_mfa"]).toBe(true);
      expect(s["invitation.max_validity_hours"]).toBe(24);

      const upd = (key: string, value: unknown) => step(ADMIN, (q) => q("select public.update_setting($1, $2, $3::jsonb)", [IDS.compound, key, JSON.stringify(value)]));
      await upd("visit.thresholds", { delivery: { warning: 10, escalation: 20 }, visitor: { warning: 200, escalation: 400 }, maintenance: { warning: 120, escalation: 240 } });
      await upd("invitation.max_validity_hours", 12);
      await upd("delivery.optional_fields", { company: true, nationality: false, vehicle: true, mobile: false });
      await upd("retention.days", { visits: 180, identity_after_last_visit: 30, notifications: 60 });
      const after = await d<Record<string, unknown>>(step(ADMIN, (q) => q("select public.admin_settings($1) d", [IDS.compound])));
      expect(after["invitation.max_validity_hours"]).toBe(12);
      expect((after["visit.thresholds"] as { delivery: { warning: number } }).delivery.warning).toBe(10);

      for (const [key, bad] of [
        ["visit.thresholds", { delivery: { warning: 30, escalation: 20 }, visitor: { warning: 1, escalation: 2 }, maintenance: { warning: 1, escalation: 2 } }],
        ["visit.thresholds", { delivery: { warning: 1, escalation: 2 } }],
        ["invitation.max_validity_hours", 200],
        ["invitation.max_validity_hours", "12"],
        ["delivery.optional_fields", { company: "yes", nationality: false, vehicle: false, mobile: false }],
        ["retention.days", { visits: 5, identity_after_last_visit: 30, notifications: 60 }],
        ["unknown.key", 1],
      ] as const) {
        await expectPgError(upd(key, bad), /INVALID_SETTING/);
      }
      await expectPgError(upd("identity.capture_enabled", true), /FORBIDDEN/);
      await expectPgError(upd("security.require_admin_mfa", false), /FORBIDDEN/);
      const audit = await raw("select details from public.audit_logs where action = 'settings.updated' order by seq");
      expect(audit.rows).toHaveLength(4);
      expect(audit.rows[1].details).toMatchObject({ key: "invitation.max_validity_hours", from: 24, to: 12 });
    });
  });
});
