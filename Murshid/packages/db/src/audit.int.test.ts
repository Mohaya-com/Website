import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, disconnectAll } from "./client";
import { auditEvent, withTenant } from "./tenant";
import { createMembership, createTenant, createUser, uid } from "./testing";
import { databaseUrls } from "./urls";

async function auditRows(tenantId: string, entityId: string) {
  return db("owner").auditLog.findMany({ where: { tenantId, entityId }, orderBy: { id: "asc" } });
}

async function verify(tenantId: string): Promise<{ checked: bigint; first_broken_id: bigint | null }> {
  const rows = await withTenant(
    { tenantId },
    (tx) =>
      tx.$queryRaw<
        Array<{ checked: bigint; first_broken_id: bigint | null }>
      >`SELECT * FROM app.audit_verify()`,
  );
  return rows[0]!;
}

describe("audit log", () => {
  let tenant: { id: string };
  let user: { id: string };

  beforeAll(async () => {
    tenant = await createTenant("audit");
    user = await createUser("auditor");
    await createMembership(tenant.id, user.id);
  });

  it("records inserts, updates and deletes with actor, request and changed fields", async () => {
    const id = uid();
    const ctx = {
      tenantId: tenant.id,
      userId: user.id,
      requestId: "req-1",
      clientIp: "10.0.0.7",
      userAgent: "vitest",
    };
    await withTenant(ctx, (tx) =>
      tx.department.create({
        data: { id, tenantId: tenant.id, code: "OPS", name: { ar: "العمليات", en: "Operations" } },
      }),
    );
    await withTenant(ctx, (tx) => tx.department.update({ where: { id }, data: { code: "ITOPS" } }), {
      reason: "rename after reorg",
    });
    await withTenant(ctx, (tx) => tx.department.update({ where: { id }, data: { code: "ITOPS" } })); // no-op
    await withTenant(ctx, (tx) => tx.department.delete({ where: { id } }));

    const rows = await auditRows(tenant.id, id);
    expect(rows.map((r) => r.action)).toEqual([
      "department.insert",
      "department.update",
      "department.delete",
    ]);
    const [ins, upd, del] = rows;
    expect(ins!.actorType).toBe("user");
    expect(ins!.actorId).toBe(user.id);
    expect(ins!.requestId).toBe("req-1");
    expect(ins!.ip).toBe("10.0.0.7");
    expect(ins!.userAgent).toBe("vitest");
    expect(ins!.before).toBeNull();
    expect((ins!.after as Record<string, unknown>).code).toBe("OPS");
    expect(upd!.changedFields).toEqual(["code"]);
    expect(upd!.reason).toBe("rename after reorg");
    expect((upd!.before as Record<string, unknown>).code).toBe("OPS");
    expect((del!.before as Record<string, unknown>).code).toBe("ITOPS");
    expect(del!.after).toBeNull();
  });

  it("uses the joined key as the entity id of association rows", async () => {
    const membershipId = (
      await db("owner").tenantMembership.findFirstOrThrow({ where: { tenantId: tenant.id, userId: user.id } })
    ).id;
    const groupId = uid();
    await withTenant({ tenantId: tenant.id, userId: user.id }, async (tx) => {
      await tx.group.create({
        data: {
          id: groupId,
          tenantId: tenant.id,
          code: `g-${groupId}`,
          name: { ar: "", en: "" },
          kind: "team",
        },
      });
      await tx.groupMember.create({ data: { tenantId: tenant.id, groupId, membershipId } });
    });
    const rows = await db("owner").auditLog.findMany({
      where: { tenantId: tenant.id, entityType: "group_member" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.entityId).toBe(`${groupId}:${membershipId}`);
  });

  it("records service events in the current tenant only", async () => {
    const id = await withTenant({ tenantId: tenant.id, userId: user.id }, (tx) =>
      auditEvent(tx, tenant.id, {
        action: "auth.sign_in",
        entityType: "user",
        entityId: user.id,
        metadata: { method: "password" },
      }),
    );
    const row = await db("owner").auditLog.findUniqueOrThrow({ where: { id } });
    expect(row.action).toBe("auth.sign_in");
    expect(row.metadata).toEqual({ method: "password" });

    const other = await createTenant("audit-other");
    await expect(
      withTenant({ tenantId: tenant.id }, (tx) => auditEvent(tx, other.id, { action: "forged" })),
    ).rejects.toThrow(/does not match/);
  });

  it("shows the app role only the current tenant's audit rows", async () => {
    const other = await createTenant("audit-peer");
    await withTenant({ tenantId: other.id }, (tx) =>
      tx.department.create({ data: { id: uid(), tenantId: other.id, code: "X", name: { ar: "", en: "" } } }),
    );
    const visible = await withTenant({ tenantId: tenant.id }, (tx) =>
      tx.auditLog.findMany({ select: { tenantId: true } }),
    );
    expect(visible.length).toBeGreaterThan(0);
    expect(new Set(visible.map((r) => r.tenantId))).toEqual(new Set([tenant.id]));
  });

  it("rejects writes to the log from the app role and changes from the owner", async () => {
    const app = new pg.Client({ connectionString: databaseUrls("test").app });
    const owner = new pg.Client({ connectionString: databaseUrls("test").owner });
    await app.connect();
    await owner.connect();
    try {
      await expect(
        app.query(
          "INSERT INTO app.audit_log (occurred_at, actor_type, action, hash) VALUES (now(), 'user', 'x', '\\x00')",
        ),
      ).rejects.toThrow(/permission denied/);
      await expect(app.query("UPDATE app.audit_log SET action = 'x'")).rejects.toThrow(/permission denied/);
      await expect(app.query("DELETE FROM app.audit_log")).rejects.toThrow(/permission denied/);
      await expect(
        owner.query("UPDATE app.audit_log SET action = 'x' WHERE tenant_id = $1", [tenant.id]),
      ).rejects.toThrow(/append-only/);
      await expect(
        owner.query("DELETE FROM app.audit_log WHERE tenant_id = $1", [tenant.id]),
      ).rejects.toThrow(/append-only/);
      await expect(owner.query("TRUNCATE app.audit_log")).rejects.toThrow(/append-only/);
    } finally {
      await app.end();
      await owner.end();
    }
  });

  it("keeps an unbroken hash chain under concurrent writers", async () => {
    const t = await createTenant("chain");
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        withTenant({ tenantId: t.id }, (tx) =>
          tx.department.create({
            data: { id: uid(), tenantId: t.id, code: `D${i}`, name: { ar: "", en: "" } },
          }),
        ),
      ),
    );
    const result = await verify(t.id);
    expect(result.first_broken_id).toBeNull();
    expect(Number(result.checked)).toBe(13); // tenant insert + 12 departments
  });

  it("detects a tampered row", async () => {
    const t = await createTenant("tamper");
    for (const code of ["A", "B", "C"]) {
      await withTenant({ tenantId: t.id }, (tx) =>
        tx.department.create({ data: { id: uid(), tenantId: t.id, code, name: { ar: "", en: "" } } }),
      );
    }
    expect((await verify(t.id)).first_broken_id).toBeNull();

    // Simulate an attacker with owner rights who disables the guard, in a transaction that rolls back.
    const owner = new pg.Client({ connectionString: databaseUrls("test").owner });
    await owner.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("ALTER TABLE app.audit_log DISABLE TRIGGER audit_log_no_update_delete");
      const target = await owner.query(
        "SELECT id FROM app.audit_log WHERE tenant_id = $1 AND entity_type = 'department' ORDER BY id LIMIT 1 OFFSET 1",
        [t.id],
      );
      await owner.query(`UPDATE app.audit_log SET after = jsonb_set(after, '{code}', '"Z"') WHERE id = $1`, [
        target.rows[0].id,
      ]);
      await owner.query("SELECT set_config('app.tenant_id', $1, true)", [t.id]);
      const res = await owner.query("SELECT checked, first_broken_id FROM app.audit_verify()");
      expect(res.rows[0].first_broken_id).toBe(target.rows[0].id);
      expect(Number(res.rows[0].checked)).toBe(2);
    } finally {
      await owner.query("ROLLBACK");
      await owner.end();
    }
    expect((await verify(t.id)).first_broken_id).toBeNull();
  });
});

describe("audit chain checkpoints", () => {
  type Recent = { full_checked: bigint | null; full_verified_at: Date | null; recent_checked: bigint; first_broken_id: bigint | null };
  const recent = async (tenantId: string) =>
    (await withTenant({ tenantId }, (tx) => tx.$queryRaw<Recent[]>`SELECT * FROM app.audit_verify_recent()`))[0]!;
  const refresh = async (tenantId: string) =>
    (
      await withTenant({ tenantId }, (tx) =>
        tx.$queryRaw<Array<{ checked: bigint; first_broken_id: bigint | null }>>`SELECT * FROM app.audit_checkpoint_refresh()`,
      )
    )[0]!;
  const addDepartments = (tenantId: string, codes: string[]) =>
    Promise.all(
      codes.map((code) =>
        withTenant({ tenantId }, (tx) => tx.department.create({ data: { id: uid(), tenantId, code, name: { ar: "", en: "" } } })),
      ),
    );

  /** Runs `fn` as an owner who disabled the append-only guard, then rolls everything back. */
  async function asAttacker(tenantId: string, fn: (owner: pg.Client) => Promise<void>) {
    const owner = new pg.Client({ connectionString: databaseUrls("test").owner });
    await owner.connect();
    try {
      await owner.query("BEGIN");
      await owner.query("ALTER TABLE app.audit_log DISABLE TRIGGER audit_log_no_update_delete");
      await owner.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      await fn(owner);
    } finally {
      await owner.query("ROLLBACK");
      await owner.end();
    }
  }

  it("re-hashes only the entries written after the last full check", async () => {
    const t = await createTenant("checkpoint");
    await addDepartments(t.id, ["A", "B", "C"]);
    // No checkpoint yet: the whole chain is checked.
    expect(await recent(t.id)).toMatchObject({ full_checked: null, recent_checked: 4n, first_broken_id: null });

    expect(await refresh(t.id)).toMatchObject({ checked: 4n, first_broken_id: null });
    await addDepartments(t.id, ["D", "E"]);
    const r = await recent(t.id);
    expect(r).toMatchObject({ full_checked: 4n, recent_checked: 2n, first_broken_id: null });
    expect(r.full_verified_at).toBeInstanceOf(Date);
    expect(await refresh(t.id)).toMatchObject({ checked: 6n, first_broken_id: null });
    expect(await recent(t.id)).toMatchObject({ full_checked: 6n, recent_checked: 0n });

    // Other tenants see only their own checkpoint, and nobody writes one by hand.
    const other = await createTenant("checkpoint-other");
    expect(await recent(other.id)).toMatchObject({ full_checked: null });
    const app = new pg.Client({ connectionString: databaseUrls("test").app });
    await app.connect();
    try {
      await app.query("BEGIN");
      await app.query("SELECT set_config('app.tenant_id', $1, true)", [t.id]);
      await expect(app.query("UPDATE app.audit_checkpoint SET checked = 0")).rejects.toThrow(/permission denied/);
    } finally {
      await app.query("ROLLBACK");
      await app.end();
    }
  });

  it("reports a chain re-hashed after an edit, or cut short, at the checkpoint's entry", async () => {
    const t = await createTenant("checkpoint-tamper");
    await addDepartments(t.id, ["A", "B", "C"]);
    await refresh(t.id);
    const [cp] = await db("owner").auditCheckpoint.findMany({ where: { tenantId: t.id } });
    expect(cp!.throughId).toBeGreaterThan(0n);

    // Edit the second entry and recompute every hash after it: the chain verifies on its own,
    // but the checkpoint's entry no longer has the hash it had.
    await asAttacker(t.id, async (owner) => {
      const second = await owner.query("SELECT id FROM app.audit_log WHERE tenant_id = $1 ORDER BY id OFFSET 1 LIMIT 1", [t.id]);
      await owner.query(`UPDATE app.audit_log SET after = jsonb_set(after, '{code}', '"Z"') WHERE id = $1`, [second.rows[0].id]);
      await owner.query(
        `DO $$ DECLARE r app.audit_log; prev bytea; h bytea; BEGIN
           FOR r IN SELECT * FROM app.audit_log WHERE tenant_id = app.current_tenant_id() ORDER BY id LOOP
             h := sha256(coalesce(prev, '\\x'::bytea) || convert_to(app.audit_canonical(r.tenant_id, r.occurred_at, r.actor_type,
               r.actor_id, r.request_id, r.action, r.entity_type, r.entity_id, r.before, r.after, r.changed_fields, r.reason,
               r.metadata, r.ip, r.user_agent), 'UTF8'));
             UPDATE app.audit_log SET prev_hash = prev, hash = h WHERE id = r.id;
             prev := h;
           END LOOP; END $$`,
      );
      const full = await owner.query("SELECT checked, first_broken_id FROM app.audit_verify()");
      expect(full.rows[0].first_broken_id).toBeNull();
      const viewer = await owner.query("SELECT first_broken_id FROM app.audit_verify_recent()");
      expect(viewer.rows[0].first_broken_id).toBe(cp!.throughId.toString());
      const nightly = await owner.query("SELECT first_broken_id FROM app.audit_checkpoint_refresh()");
      expect(nightly.rows[0].first_broken_id).toBe(cp!.throughId.toString());
    });

    // Delete the newest entries: what is left verifies, but the checkpoint's entry is gone.
    await asAttacker(t.id, async (owner) => {
      await owner.query("DELETE FROM app.audit_log WHERE tenant_id = $1 AND id >= $2", [t.id, cp!.throughId.toString()]);
      expect((await owner.query("SELECT first_broken_id FROM app.audit_verify()")).rows[0].first_broken_id).toBeNull();
      const viewer = await owner.query("SELECT first_broken_id FROM app.audit_verify_recent()");
      expect(viewer.rows[0].first_broken_id).toBe(cp!.throughId.toString());
    });

    expect(await recent(t.id)).toMatchObject({ full_checked: 4n, first_broken_id: null });
  });
});

describe("outbox relay functions", () => {
  it("claims each event once, completes it and schedules retries", async () => {
    const t = await createTenant("outbox");
    const ids = [uid(), uid(), uid()];
    await withTenant({ tenantId: t.id }, (tx) =>
      tx.outboxEvent.createMany({
        data: ids.map((id) => ({ id, tenantId: t.id, type: "test.event", payload: { n: id } })),
      }),
    );
    type Claimed = { id: string; attempts: number };
    const claim = (n: number) =>
      db("app").$queryRaw<
        Claimed[]
      >`SELECT id, attempts FROM app.outbox_claim(${n}::int, 300) WHERE tenant_id = ${t.id}::uuid`;

    const [first, second] = await Promise.all([claim(100), claim(100)]);
    const claimed = [...first, ...second].map((r) => r.id).filter((id) => ids.includes(id));
    expect(new Set(claimed)).toEqual(new Set(ids)); // every event claimed
    expect(claimed).toHaveLength(ids.length); // and only once

    await db("app").$executeRaw`SELECT app.outbox_complete(${ids.slice(0, 2)}::uuid[])`;
    await db("app").$executeRaw`SELECT app.outbox_fail(${ids[2]}::uuid, 'boom', 0)`;
    const rows = await db("owner").outboxEvent.findMany({
      where: { id: { in: ids } },
      orderBy: { id: "asc" },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(ids[0]!)!.processedAt).not.toBeNull();
    expect(byId.get(ids[2]!)!.processedAt).toBeNull();
    expect(byId.get(ids[2]!)!.lastError).toBe("boom");

    const retry = await claim(100);
    const retried = retry.find((r) => r.id === ids[2]);
    expect(retried?.attempts).toBe(2);
  });
});

describe("platform functions", () => {
  it("lets only platform administrators open a bounded, audited break-glass grant", async () => {
    const t = await createTenant("bg");
    const admin = await createUser("platform-admin");
    const nobody = await createUser("nobody");
    await db("owner").platformAdmin.create({ data: { userId: admin.id } });

    const open = (userId: string, reason: string, minutes: number) =>
      withTenant(
        { tenantId: null, userId },
        (tx) =>
          tx.$queryRaw<
            Array<{ id: string }>
          >`SELECT app.platform_open_break_glass(${uid()}::uuid, ${t.id}::uuid, ${reason}, ${minutes}::int) AS id`,
      );

    await expect(open(nobody.id, "investigating an incident", 30)).rejects.toThrow(
      /not a platform administrator/,
    );
    await expect(open(admin.id, "short", 30)).rejects.toThrow(/at least 10 characters/);
    await expect(open(admin.id, "investigating an incident", 600)).rejects.toThrow(/between 5 and 240/);
    const [row] = await open(admin.id, "investigating an incident", 30);

    const active = await db("app").$queryRaw<
      Array<{ id: string | null }>
    >`SELECT app.active_break_glass(${admin.id}::uuid, ${t.id}::uuid) AS id`;
    expect(active[0]!.id).toBe(row!.id);
    const audit = await db("owner").auditLog.findFirstOrThrow({
      where: { tenantId: t.id, entityType: "break_glass_grant" },
    });
    expect(audit.actorType).toBe("platform");
    expect(audit.actorId).toBe(admin.id);
  });
});

afterAll(async () => {
  await disconnectAll();
});
