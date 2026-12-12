import { describe, expect, it } from "vitest";
import { as, expectPgError, IDS } from "./helpers";

const ADMIN2 = { id: IDS.admin, aal: "aal2" as const };

describe("anonymous access", () => {
  it.each(["profiles", "access_visits", "visitor_profiles", "villas", "audit_logs", "notifications", "maintenance_requests"])(
    "anon cannot read %s",
    async (table) => {
      await as("anon", (q) => expectPgError(q(`select * from public.${table}`), /permission denied/));
    },
  );
});

describe("internal helpers", () => {
  it("anon can't run trigger / cron helpers in the app schema", async () => {
    await as("service", async (q) => {
      const r = await q(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'app' and p.proname in ('kick_push_dispatch', 'prune_outbox', 'outbox_after_insert')
          and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
      expect(r.rows).toEqual([]);
    });
  });
});

describe("resident isolation (villa level)", () => {
  it("sees only own villa visits", async () => {
    const rows = await as({ id: IDS.resident12 }, async (q) =>
      (await q("select v.number from public.access_visits a join public.villas v on v.id = a.villa_id")).rows);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.number === "12")).toBe(true);
  });

  it("cannot see another villa's visits even by id", async () => {
    const count = await as({ id: IDS.resident12 }, async (q) =>
      (await q("select count(*)::int c from public.access_visits a join public.villas v on v.id = a.villa_id where v.number = '27'")).rows[0].c);
    expect(count).toBe(0);
  });

  it("sees only own villa row and own profile", async () => {
    await as({ id: IDS.resident12 }, async (q) => {
      expect((await q("select number from public.villas")).rows).toEqual([{ number: "12" }]);
      expect((await q("select id from public.profiles")).rows).toEqual([{ id: IDS.resident12 }]);
    });
  });

  it("cannot read visitor profiles, alerts or audit logs", async () => {
    await as({ id: IDS.resident12 }, async (q) => {
      expect((await q("select id from public.visitor_profiles")).rowCount).toBe(0);
      expect((await q("select id from public.security_alerts")).rowCount).toBe(0);
      expect((await q("select id from public.audit_logs")).rowCount).toBe(0);
    });
  });

  it("cannot read identity hash/ciphertext columns", async () => {
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select national_id_hmac from public.profiles"), /permission denied/));
    await as({ id: IDS.resident12 }, (q) => expectPgError(q("select national_id_cipher from public.profiles"), /permission denied/));
  });

  it("cannot write tables directly", async () => {
    await as({ id: IDS.resident12 }, (q) =>
      expectPgError(q("update public.profiles set full_name = 'x' where id = $1", [IDS.resident12]), /permission denied/));
    await as({ id: IDS.resident12 }, (q) =>
      expectPgError(q("insert into public.notifications (compound_id, recipient_id, event, dedupe_key) values ($1,$2,'visitor_arrived','x')", [IDS.compound, IDS.resident12]), /permission denied/));
    await as({ id: IDS.resident12 }, (q) =>
      expectPgError(q("delete from public.access_visits"), /permission denied/));
  });
});

describe("account status", () => {
  it("suspended resident sees no compound data", async () => {
    await as({ id: IDS.suspended60 }, async (q) => {
      expect((await q("select id from public.villas")).rowCount).toBe(0);
      expect((await q("select id from public.access_visits")).rowCount).toBe(0);
      expect((await q("select id from public.compounds")).rowCount).toBe(0);
    });
  });

  it("pending resident sees own profile and registration only", async () => {
    await as({ id: IDS.pending45 }, async (q) => {
      expect((await q("select status from public.profiles")).rows).toEqual([{ status: "pending" }]);
      expect((await q("select status from public.resident_registration_requests")).rows).toEqual([{ status: "pending" }]);
      expect((await q("select id from public.villas")).rowCount).toBe(0);
    });
  });
});

describe("security guard", () => {
  it("sees all visits and visitor profiles of the compound", async () => {
    await as({ id: IDS.guard }, async (q) => {
      expect((await q("select id from public.access_visits")).rowCount).toBe(2);
      expect((await q("select full_name, id_last4 from public.visitor_profiles")).rowCount).toBe(3);
      expect((await q("select id from public.villas")).rowCount).toBe(120);
    });
  });

  it("cannot read visitor identity hashes", async () => {
    await as({ id: IDS.guard }, (q) => expectPgError(q("select id_hmac from public.visitor_profiles"), /permission denied/));
  });

  it("has no maintenance, audit or resident profile access", async () => {
    await as({ id: IDS.guard }, async (q) => {
      expect((await q("select id from public.maintenance_requests")).rowCount).toBe(0);
      expect((await q("select id from public.maintenance_technicians")).rowCount).toBe(0);
      expect((await q("select id from public.audit_logs")).rowCount).toBe(0);
      expect((await q("select id from public.profiles")).rows).toEqual([{ id: IDS.guard }]);
    });
  });
});

describe("admin and MFA", () => {
  it("admin without MFA (aal1) gets no admin data", async () => {
    await as({ id: IDS.admin, aal: "aal1" }, async (q) => {
      expect((await q("select id from public.resident_registration_requests")).rowCount).toBe(0);
      expect((await q("select id from public.access_visits")).rowCount).toBe(0);
    });
  });

  it("admin with MFA (aal2) sees compound data", async () => {
    await as(ADMIN2, async (q) => {
      expect((await q("select id from public.resident_registration_requests")).rowCount).toBe(4);
      expect((await q("select id from public.profiles")).rowCount).toBe(7);
      expect((await q("select id from public.maintenance_technicians")).rowCount).toBe(3);
    });
  });
});

describe("compound isolation", () => {
  const OTHER = "00000000-0000-4000-8000-0000000000aa";
  const setup = async (q: (s: string, p?: unknown[]) => Promise<unknown>) => {
    await q("insert into public.compounds (id, slug, name_ar, name_en) values ($1, 'other', 'مجمع آخر', 'Other Compound')", [OTHER]);
    await q("insert into public.villas (compound_id, number) values ($1, '1')", [OTHER]);
    await q(`insert into public.access_visits (compound_id, villa_id, kind, visitor_name, checked_in_by)
             select $1, v.id, 'visitor', 'زائر آخر', $2 from public.villas v where v.compound_id = $1`, [OTHER, IDS.guard]);
  };

  it("guard of Mohaya cannot see another compound's visits or villas", async () => {
    await as({ id: IDS.guard }, async (q) => {
      expect((await q("select id from public.access_visits where compound_id = $1", [OTHER])).rowCount).toBe(0);
      expect((await q("select id from public.villas where compound_id = $1", [OTHER])).rowCount).toBe(0);
    }, setup);
  });

  it("admin of Mohaya cannot see another compound's data", async () => {
    await as(ADMIN2, async (q) => {
      expect((await q("select id from public.access_visits where compound_id = $1", [OTHER])).rowCount).toBe(0);
      expect((await q("select id from public.compounds where id = $1", [OTHER])).rowCount).toBe(0);
    }, setup);
  });
});
