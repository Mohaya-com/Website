import { describe, expect, it } from "vitest";
import { expectPgError, IDS, scenario } from "./helpers";

const NEW_USER = "30000000-0000-4000-8000-000000000099";
const HMAC_99 = "a".repeat(64);

async function createAuthUser(raw: (s: string, p?: unknown[]) => Promise<unknown>, id = NEW_USER) {
  await raw("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@accounts.mohaya.invalid`]);
}

const register = (villa: string, hmac: string | null = HMAC_99, id = NEW_USER) => (q: (s: string, p?: unknown[]) => Promise<{ rows: { r: string }[] }>) =>
  q("select public.register_resident($1, 'mohaya', $2, 'مستخدم تجريبي', '+966500000099', $3, null, '0099') r", [id, villa, hmac]);

describe("resident registration workflow", () => {
  it("submit → pending → admin approves → active primary resident, notified, audited", async () => {
    await scenario(async (step, raw) => {
      await createAuthUser(raw);
      await step("service", register("99"));

      const pending = (await raw("select status from public.profiles where id = $1", [NEW_USER])).rows[0];
      expect(pending.status).toBe("pending");

      // Admins are told about the new registration
      const adminNote = await raw("select count(*)::int c from public.notifications where recipient_id = $1 and event = 'registration_submitted'", [IDS.admin]);
      expect(adminNote.rows[0].c).toBe(1);

      // Pending resident cannot see villa data before approval
      await step({ id: NEW_USER }, async (q) => {
        expect((await q("select id from public.villas")).rowCount).toBe(0);
      });

      const reqId = (await raw("select id from public.resident_registration_requests where profile_id = $1", [NEW_USER])).rows[0].id;
      await step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.review_registration($1, true, null)", [reqId]));

      const after = await raw(`select p.status, m.is_primary, v.number from public.profiles p
        join public.compound_memberships m on m.profile_id = p.id join public.villas v on v.id = m.villa_id where p.id = $1`, [NEW_USER]);
      expect(after.rows[0]).toEqual({ status: "active", is_primary: true, number: "99" });

      const note = await raw("select event from public.notifications where recipient_id = $1", [NEW_USER]);
      expect(note.rows.map((r) => r.event)).toContain("registration_approved");

      const audit = await raw("select action from public.audit_logs where entity_id = $1 order by seq", [reqId]);
      expect(audit.rows.map((r) => r.action)).toEqual(["registration.submitted", "registration.approved"]);

      // Now the resident can see their villa
      await step({ id: NEW_USER }, async (q) => {
        expect((await q("select number from public.villas")).rows).toEqual([{ number: "99" }]);
      });

      // Reviewing twice is refused
      await expectPgError(step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.review_registration($1, false, null)", [reqId])), /ALREADY_REVIEWED/);
    });
  });

  it("admin can reject; rejected account gets no access", async () => {
    await scenario(async (step, raw) => {
      await createAuthUser(raw);
      await step("service", register("98"));
      const reqId = (await raw("select id from public.resident_registration_requests where profile_id = $1", [NEW_USER])).rows[0].id;
      await step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.review_registration($1, false, 'Villa owner could not be verified')", [reqId]));
      expect((await raw("select status from public.profiles where id = $1", [NEW_USER])).rows[0].status).toBe("rejected");
      await step({ id: NEW_USER }, async (q) => {
        expect((await q("select id from public.villas")).rowCount).toBe(0);
      });
    });
  });

  it("refuses duplicates: registered villa, pending villa, same identity, unknown villa", async () => {
    await scenario(async (step, raw) => {
      await createAuthUser(raw);
      await expectPgError(step("service", register("12")), /VILLA_ALREADY_REGISTERED/);
      await expectPgError(step("service", register("45")), /VILLA_REGISTRATION_PENDING/);
      await expectPgError(step("service", register("500")), /VILLA_NOT_FOUND/);
      const seededHmac = (await raw("select national_id_hmac h from public.profiles where id = $1", [IDS.resident27])).rows[0].h;
      await expectPgError(step("service", register("97", seededHmac)), /IDENTITY_ALREADY_REGISTERED/);
    });
  });

  it("only MFA-verified admins can review", async () => {
    await scenario(async (step, raw) => {
      const reqId = (await raw("select id from public.resident_registration_requests where profile_id = $1", [IDS.pending45])).rows[0].id;
      await expectPgError(step({ id: IDS.admin, aal: "aal1" }, (q) => q("select public.review_registration($1, true, null)", [reqId])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.review_registration($1, true, null)", [reqId])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.resident12 }, (q) => q("select public.review_registration($1, true, null)", [reqId])), /FORBIDDEN/);
    });
  });

  it("clients cannot call the service-only registration function", async () => {
    await scenario(async (step) => {
      await expectPgError(step({ id: IDS.resident12 }, register("99", HMAC_99, IDS.resident12)), /permission denied/);
      await expectPgError(step("anon", register("99")), /permission denied/);
    });
  });
});

describe("account suspension", () => {
  it("admin suspends and reactivates; suspended user loses access immediately", async () => {
    await scenario(async (step) => {
      await step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.set_account_status($1, 'suspended', 'test')", [IDS.resident27]));
      await step({ id: IDS.resident27 }, async (q) => {
        expect((await q("select id from public.access_visits")).rowCount).toBe(0);
      });
      await step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.set_account_status($1, 'active', null)", [IDS.resident27]));
      await step({ id: IDS.resident27 }, async (q) => {
        expect((await q("select id from public.access_visits")).rowCount).toBe(1);
      });
    });
  });

  it("guards and residents cannot suspend accounts; admin cannot suspend self", async () => {
    await scenario(async (step) => {
      await expectPgError(step({ id: IDS.guard }, (q) => q("select public.set_account_status($1, 'suspended', null)", [IDS.resident27])), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.admin, aal: "aal2" }, (q) => q("select public.set_account_status($1, 'suspended', null)", [IDS.admin])), /CANNOT_CHANGE_SELF/);
    });
  });
});

describe("staff accounts", () => {
  it("only an active admin can create guard accounts", async () => {
    await scenario(async (step, raw) => {
      await createAuthUser(raw);
      const call = (q: (s: string, p?: unknown[]) => Promise<unknown>) =>
        q("select public.create_staff_profile($1, $2, 'SECURITY_GUARD', 'حارس جديد تجريبي', 'guard.new', 'G-2001', null)", [NEW_USER, IDS.compound]);
      await expectPgError(step({ id: IDS.guard }, call), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.resident12 }, call), /FORBIDDEN/);
      await expectPgError(step({ id: IDS.admin, aal: "aal1" }, call), /FORBIDDEN/);
      await step({ id: IDS.admin, aal: "aal2" }, call);
      const r = await raw("select role from public.compound_memberships where profile_id = $1", [NEW_USER]);
      expect(r.rows).toEqual([{ role: "SECURITY_GUARD" }]);
    });
  });
});
