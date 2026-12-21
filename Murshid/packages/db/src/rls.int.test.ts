import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, disconnectAll } from "./client";
import { withTenant } from "./tenant";
import { createDepartment, createMembership, createTenant, createUser, uid } from "./testing";
import { databaseUrls } from "./urls";

/** Tables that are deliberately not row-audited. */
const NOT_AUDITED = new Set([
  "audit_log",
  "outbox_event",
  "notification",
  // Phase 2: high-volume or records in their own right; private advisor chats (see migration).
  "knowledge_chunk",
  "ai_interaction",
  "maturity_snapshot",
  "advisor_conversation",
  "advisor_message",
  // Phase 3: counters, regenerated schedules, derived load and the delivery log (see migration).
  "tenant_counter",
  "reminder",
  "workload_snapshot",
  "notification_delivery",
  // Phase 4: SLA clock bookkeeping, the ITSM activity log, derived KPI values, sync bookkeeping.
  "sla_timer",
  "itsm_activity",
  "kpi_measurement",
  "external_record_ref",
  "sync_run",
  // Phase 5: derived dashboard rollups.
  "daily_rollup",
  // Phase 6: calendar sync bookkeeping; the audit chain's own checkpoint.
  "calendar_event_link",
  "audit_checkpoint",
]);

interface TableInfo {
  relname: string;
  rls: boolean;
  forced: boolean;
  policies: number;
  has_tenant: boolean;
  audited: boolean;
}

async function catalogue(): Promise<TableInfo[]> {
  return db("owner").$queryRaw<TableInfo[]>`
    SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped) AS has_tenant,
           EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'audit_row') AS audited
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p')
     ORDER BY c.relname`;
}

describe("row-level security catalogue", () => {
  it("enables RLS with at least one policy on every tenant table", async () => {
    const tables = await catalogue();
    const tenantTables = tables.filter((t) => t.has_tenant || t.relname === "tenant");
    expect(tenantTables.length).toBeGreaterThan(20);
    const missing = tenantTables.filter((t) => !t.rls || t.policies === 0).map((t) => t.relname);
    expect(missing).toEqual([]);
  });

  it("puts the audit trigger on every business table", async () => {
    const tables = await catalogue();
    const missing = tables.filter((t) => !NOT_AUDITED.has(t.relname) && !t.audited).map((t) => t.relname);
    expect(missing).toEqual([]);
  });

  it("lets a status filter narrow an index scan under row-level security (bootstrap's LEAKPROOF_ENUMS)", async () => {
    const leakproof = await db("owner").$queryRaw<Array<{ proname: string; proleakproof: boolean }>>`
      SELECT proname, proleakproof FROM pg_proc WHERE proname IN ('enum_eq', 'enum_ne') ORDER BY proname`;
    expect(leakproof).toEqual([
      { proname: "enum_eq", proleakproof: true },
      { proname: "enum_ne", proleakproof: true },
    ]);
    const tenant = await createTenant("leakproof");
    const plan = await withTenant({ tenantId: tenant.id }, async (tx) => {
      await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
      const rows = await tx.$queryRaw<Array<{ "QUERY PLAN": string }>>`
        EXPLAIN SELECT id FROM app.incident WHERE status IN (CAST(${"new"} AS app."IncidentStatus"), CAST(${"on_hold"} AS app."IncidentStatus"))`;
      return rows.map((r) => r["QUERY PLAN"]).join("\n");
    });
    // The status condition is part of the index condition, not a filter applied afterwards.
    expect(plan).toMatch(/Index Cond: \(.*status = ANY/s);
  });

  it("runs the app and platform roles without BYPASSRLS and without table ownership", async () => {
    const roles = await db("owner").$queryRaw<
      Array<{ rolname: string; rolbypassrls: boolean; rolsuper: boolean }>
    >`
      SELECT rolname, rolbypassrls, rolsuper FROM pg_roles WHERE rolname IN ('murshid_app', 'murshid_platform')`;
    expect(roles).toHaveLength(2);
    for (const r of roles) {
      expect(r.rolbypassrls).toBe(false);
      expect(r.rolsuper).toBe(false);
    }
    const owned = await db("owner").$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pg_tables WHERE schemaname IN ('app', 'auth') AND tableowner <> 'murshid_owner'`;
    expect(owned[0]!.n).toBe(0);
  });
});

describe("tenant isolation through withTenant()", () => {
  let a: { id: string }, b: { id: string };
  let deptA: string, deptB: string;
  let userA: { id: string };

  beforeAll(async () => {
    a = await createTenant("iso-a");
    b = await createTenant("iso-b");
    deptA = await createDepartment(a.id, "IT");
    deptB = await createDepartment(b.id, "IT");
    userA = await createUser("iso-user");
    await createMembership(a.id, userA.id);
  });

  it("returns only the current tenant's rows", async () => {
    const rows = await withTenant({ tenantId: a.id }, (tx) =>
      tx.department.findMany({ where: { id: { in: [deptA, deptB] } } }),
    );
    expect(rows.map((r) => r.id)).toEqual([deptA]);
  });

  it("returns nothing without a tenant context (fails closed)", async () => {
    const rows = await withTenant({ tenantId: null }, (tx) =>
      tx.department.findMany({ where: { id: { in: [deptA, deptB] } } }),
    );
    expect(rows).toEqual([]);
  });

  it("does not leak another tenant's row by id", async () => {
    const row = await withTenant({ tenantId: a.id }, (tx) =>
      tx.department.findUnique({ where: { id: deptB } }),
    );
    expect(row).toBeNull();
  });

  it("rejects writing a row into another tenant", async () => {
    await expect(
      withTenant({ tenantId: a.id }, (tx) =>
        tx.department.create({ data: { id: uid(), tenantId: b.id, code: "HACK", name: { ar: "", en: "" } } }),
      ),
    ).rejects.toThrow();
  });

  it("cannot update or delete another tenant's rows", async () => {
    const updated = await withTenant({ tenantId: a.id }, (tx) =>
      tx.department.updateMany({ where: { id: deptB }, data: { code: "CHANGED" } }),
    );
    expect(updated.count).toBe(0);
    const deleted = await withTenant({ tenantId: a.id }, (tx) =>
      tx.department.deleteMany({ where: { id: deptB } }),
    );
    expect(deleted.count).toBe(0);
    const still = await db("owner").department.findUnique({ where: { id: deptB } });
    expect(still?.code).toBe("IT");
  });

  it("lets users see their own memberships in other tenants, and only those", async () => {
    const other = await createUser("iso-other");
    await createMembership(b.id, other.id);
    const rows = await withTenant({ tenantId: b.id, userId: userA.id }, (tx) =>
      tx.tenantMembership.findMany(),
    );
    const userIds = new Set(rows.map((r) => r.userId));
    expect(userIds.has(other.id)).toBe(true); // tenant B's own members
    const own = await withTenant({ tenantId: null, userId: userA.id }, (tx) =>
      tx.tenantMembership.findMany(),
    );
    expect(own.map((m) => m.tenantId)).toEqual([a.id]);
  });

  it("shows a tenant row only to its members or within its context", async () => {
    const visible = await withTenant({ tenantId: null, userId: userA.id }, (tx) =>
      tx.tenant.findMany({ where: { id: { in: [a.id, b.id] } } }),
    );
    expect(visible.map((t) => t.id)).toEqual([a.id]);
  });

  it("shares global rows with every tenant but only lets the platform role write them", async () => {
    const globalRoleId = uid();
    await db("platform").$transaction(async (tx) => {
      await tx.role.create({
        data: {
          id: globalRoleId,
          tenantId: null,
          key: `g-${globalRoleId}`,
          name: { ar: "", en: "" },
          permissions: [],
        },
      });
    });
    const seenByA = await withTenant({ tenantId: a.id }, (tx) =>
      tx.role.findUnique({ where: { id: globalRoleId } }),
    );
    const seenByB = await withTenant({ tenantId: b.id }, (tx) =>
      tx.role.findUnique({ where: { id: globalRoleId } }),
    );
    expect(seenByA?.id).toBe(globalRoleId);
    expect(seenByB?.id).toBe(globalRoleId);

    await expect(
      withTenant({ tenantId: a.id }, (tx) =>
        tx.role.create({
          data: { id: uid(), tenantId: null, key: "app-global", name: { ar: "", en: "" }, permissions: [] },
        }),
      ),
    ).rejects.toThrow();
    const changed = await withTenant({ tenantId: a.id }, (tx) =>
      tx.role.updateMany({ where: { id: globalRoleId }, data: { permissions: ["audit:read"] } }),
    );
    expect(changed.count).toBe(0);
    await expect(
      db("platform").department.create({
        data: { id: uid(), tenantId: a.id, code: "P", name: { ar: "", en: "" } },
      }),
    ).rejects.toThrow();
  });

  it("enforces one global row per key (NULLS NOT DISTINCT)", async () => {
    const key = `dup-${uid()}`;
    const create = () =>
      db("platform").role.create({
        data: { id: uid(), tenantId: null, key, name: { ar: "", en: "" }, permissions: [] },
      });
    await create();
    await expect(create()).rejects.toThrow();
  });
});

describe("raw SQL as the app role", () => {
  it("sees no tenant-owned row without a tenant context", async () => {
    const t = await createTenant("raw");
    await createDepartment(t.id, "RAW");
    const client = new pg.Client({ connectionString: databaseUrls("test").app });
    await client.connect();
    try {
      const tables = (await catalogue()).filter((x) => x.has_tenant);
      for (const table of tables) {
        const res = await client.query(
          `SELECT count(*)::int AS n FROM app.${table.relname} WHERE tenant_id IS NOT NULL`,
        );
        expect({ table: table.relname, n: res.rows[0].n }).toEqual({ table: table.relname, n: 0 });
      }
      const tenants = await client.query("SELECT count(*)::int AS n FROM app.tenant");
      expect(tenants.rows[0].n).toBe(0);
    } finally {
      await client.end();
    }
  });

  it("cannot call owner-only functions", async () => {
    const client = new pg.Client({ connectionString: databaseUrls("test").app });
    await client.connect();
    try {
      await expect(client.query("SELECT app.platform_list_tenants()")).rejects.toThrow(/permission denied/);
      await expect(
        client.query("SELECT app._audit_insert(NULL, 'x', NULL, NULL, NULL, NULL, NULL, NULL, NULL)"),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await client.end();
    }
  });
});

afterAll(async () => {
  await disconnectAll();
});
