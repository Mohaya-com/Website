import { describe, expect, it } from "vitest";
import { expectPgError, IDS, scenario } from "./helpers";

describe("data integrity", () => {
  it("rejects invalid status transitions", async () => {
    await scenario(async (_step, raw) => {
      await raw("savepoint a");
      const exited = (await raw("select id from public.access_visits where status = 'exited' limit 1")).rows[0].id;
      await expectPgError(raw("update public.access_visits set status = 'inside', checked_out_at = null, checked_out_by = null where id = $1", [exited]), /ALREADY_CHECKED_OUT|INVALID_TRANSITION/);
      await raw("rollback to savepoint a");
      await expectPgError(raw("update public.profiles set status = 'pending' where id = $1", [IDS.resident12]), /INVALID_TRANSITION/);
    });
  });

  it("prevents a second check-out on the same visit", async () => {
    await scenario(async (_step, raw) => {
      const exited = (await raw("select id from public.access_visits where status = 'exited' limit 1")).rows[0].id;
      await expectPgError(raw("update public.access_visits set checked_out_at = now() where id = $1", [exited]), /ALREADY_CHECKED_OUT/);
    });
  });

  it("prevents duplicate active visits for the same person", async () => {
    await scenario(async (_step, raw) => {
      await expectPgError(raw(`insert into public.access_visits (compound_id, villa_id, kind, visitor_profile_id, visitor_name, checked_in_by)
        select compound_id, villa_id, 'delivery', visitor_profile_id, visitor_name, checked_in_by from public.access_visits where status = 'inside' limit 1`),
        /visits_one_open_per_visitor|duplicate key/);
    });
  });

  it("prevents two active primary residents for one villa", async () => {
    await scenario(async (_step, raw) => {
      await raw("insert into auth.users (id, email) values ('30000000-0000-4000-8000-000000000001', 'x@accounts.mohaya.invalid')");
      await raw("insert into public.profiles (id, full_name, status) values ('30000000-0000-4000-8000-000000000001', 'مستخدم ثان', 'active')");
      await expectPgError(raw(`insert into public.compound_memberships (compound_id, profile_id, role, villa_id, is_primary)
        select compound_id, '30000000-0000-4000-8000-000000000001', 'RESIDENT', villa_id, true from public.compound_memberships where profile_id = $1`, [IDS.resident12]),
        /memberships_one_primary_per_villa|duplicate key/);
    });
  });

  it("rejects malformed data via check constraints", async () => {
    await scenario(async (_step, raw) => {
      await raw("savepoint a");
      await expectPgError(raw("update public.profiles set mobile = '0501234567' where id = $1", [IDS.resident12]), /check constraint/);
      await raw("rollback to savepoint a");
      await expectPgError(raw(`insert into public.visitor_invitations (compound_id, villa_id, created_by, visitor_name, visitor_mobile, valid_from, valid_until, token_hash)
        select compound_id, villa_id, profile_id, 'ضيف', '+966500000077', now(), now() - interval '1 hour', repeat('b', 64)
        from public.compound_memberships where profile_id = $1`, [IDS.resident12]), /check constraint/);
    });
  });

  it("deduplicates notifications and creates one outbox row each", async () => {
    await scenario(async (_step, raw) => {
      await raw("select app.notify($1, $2, 'visitor_arrived', '{}'::jsonb, '/resident', 'dup-test')", [IDS.compound, IDS.resident12]);
      await raw("select app.notify($1, $2, 'visitor_arrived', '{}'::jsonb, '/resident', 'dup-test')", [IDS.compound, IDS.resident12]);
      const n = await raw("select count(*)::int c from public.notifications where dedupe_key = 'dup-test'");
      const o = await raw("select count(*)::int c from public.notification_outbox o join public.notifications n on n.id = o.notification_id where n.dedupe_key = 'dup-test'");
      expect(n.rows[0].c).toBe(1);
      expect(o.rows[0].c).toBe(1);
    });
  });
});

describe("audit log", () => {
  it("is append-only, even for the database owner", async () => {
    await scenario(async (_step, raw) => {
      await raw("select app.audit($1, 'test.event', 'test', null, '{}'::jsonb)", [IDS.compound]);
      await raw("savepoint a");
      await expectPgError(raw("update public.audit_logs set action = 'tampered'"), /AUDIT_IMMUTABLE/);
      await raw("rollback to savepoint a");
      await expectPgError(raw("delete from public.audit_logs"), /AUDIT_IMMUTABLE/);
    });
  });

  it("hash chain verifies, and detects tampering", async () => {
    await scenario(async (_step, raw) => {
      for (let i = 0; i < 3; i++) await raw("select app.audit($1, 'test.event', 'test', null, jsonb_build_object('i', $2::int))", [IDS.compound, i]);
      expect((await raw("select public.verify_audit_chain() s")).rows[0].s).toBeNull();
      await raw("alter table public.audit_logs disable trigger audit_no_update");
      await raw("update public.audit_logs set details = '{\"i\":99}' where seq = (select max(seq) - 1 from public.audit_logs)");
      const broken = (await raw("select public.verify_audit_chain() s")).rows[0].s;
      expect(broken).not.toBeNull();
    });
  });

  it("admins (MFA) can read audit logs; residents cannot", async () => {
    await scenario(async (step, raw) => {
      await raw("select app.audit($1, 'test.event', 'test', null, '{}'::jsonb)", [IDS.compound]);
      const adminCount = await step({ id: IDS.admin, aal: "aal2" }, async (q) => (await q("select count(*)::int c from public.audit_logs")).rows[0].c);
      expect(adminCount).toBeGreaterThan(0);
      const resCount = await step({ id: IDS.resident12 }, async (q) => (await q("select count(*)::int c from public.audit_logs")).rows[0].c);
      expect(resCount).toBe(0);
    });
  });
});
