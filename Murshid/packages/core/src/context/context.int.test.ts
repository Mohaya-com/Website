import { db, disconnectAll, withTenant } from "@murshid/db";
import { createMembership, createTenant, createUser, uid } from "@murshid/db/testing";
import { SodViolationError, SYSTEM_ROLES } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enforceSod } from "../sod";
import { listUserTenants, resolveContext } from "./index";

async function systemRole(key: keyof typeof SYSTEM_ROLES): Promise<string> {
  const existing = await db("owner").role.findFirst({ where: { tenantId: null, key } });
  if (existing) return existing.id;
  const id = uid();
  await db("owner").role.create({
    data: {
      id,
      tenantId: null,
      key,
      name: SYSTEM_ROLES[key].name,
      permissions: SYSTEM_ROLES[key].permissions,
      isSystem: true,
    },
  });
  return id;
}

describe("request context", () => {
  let tenant: { id: string };
  let other: { id: string };
  let user: { id: string };
  let membershipId: string;

  beforeAll(async () => {
    tenant = await createTenant("ctx");
    other = await createTenant("ctx-other");
    user = await createUser("ctx-user");
    membershipId = await createMembership(tenant.id, user.id);
    const domainOwner = await systemRole("domain_owner");
    const executor = await systemRole("task_executor");
    const domainId = uid();
    await db("owner").roleAssignment.createMany({
      data: [
        {
          id: uid(),
          tenantId: tenant.id,
          membershipId,
          roleId: executor,
          scopeType: "tenant",
          scopeId: null,
        },
        {
          id: uid(),
          tenantId: tenant.id,
          membershipId,
          roleId: domainOwner,
          scopeType: "domain",
          scopeId: domainId,
        },
      ],
    });
  });

  it("builds the subject from scoped role assignments, with system permissions from code", async () => {
    const ctx = await resolveContext({ userId: user.id, tenantId: tenant.id, requestId: "r1" });
    expect(ctx).not.toBeNull();
    expect(ctx!.membershipId).toBe(membershipId);
    expect(ctx!.actorType).toBe("user");
    expect(ctx!.privileged).toBe(false);
    const scopes = ctx!.subject.assignments.map((a) => [a.roleKey, a.scopeType]);
    expect(scopes).toEqual(
      expect.arrayContaining([
        ["task_executor", "tenant"],
        ["domain_owner", "domain"],
      ]),
    );
    expect(ctx!.subject.assignments.find((a) => a.roleKey === "domain_owner")!.permissions).toEqual(
      SYSTEM_ROLES.domain_owner.permissions,
    );
  });

  it("refuses a tenant the user does not belong to", async () => {
    expect(await resolveContext({ userId: user.id, tenantId: other.id, requestId: "r2" })).toBeNull();
  });

  it("refuses suspended memberships and suspended tenants", async () => {
    const t = await createTenant("ctx-suspended");
    const u = await createUser("ctx-suspended");
    const m = await createMembership(t.id, u.id);
    await db("owner").tenantMembership.update({ where: { id: m }, data: { status: "suspended" } });
    expect(await resolveContext({ userId: u.id, tenantId: t.id, requestId: "r3" })).toBeNull();
    await db("owner").tenantMembership.update({ where: { id: m }, data: { status: "active" } });
    await db("owner").tenant.update({ where: { id: t.id }, data: { status: "suspended" } });
    expect(await resolveContext({ userId: u.id, tenantId: t.id, requestId: "r4" })).toBeNull();
  });

  it("lists only the user's own tenants", async () => {
    const consultant = await createUser("consultant");
    await createMembership(tenant.id, consultant.id);
    await createMembership(other.id, consultant.id);
    const list = await listUserTenants(consultant.id);
    expect(list.map((t) => t.tenantId).sort()).toEqual([tenant.id, other.id].sort());
    expect((await listUserTenants(user.id)).map((t) => t.tenantId)).toEqual([tenant.id]);
  });

  it("gives a platform administrator read-only access only through an active break-glass grant", async () => {
    const admin = await createUser("ctx-platform");
    await db("owner").platformAdmin.create({ data: { userId: admin.id } });
    expect(await resolveContext({ userId: admin.id, tenantId: tenant.id, requestId: "r5" })).toBeNull();
    await withTenant(
      { tenantId: null, userId: admin.id },
      (tx) =>
        tx.$queryRaw`SELECT app.platform_open_break_glass(${uid()}::uuid, ${tenant.id}::uuid, ${"customer support ticket 42"}, 15)`,
    );
    const ctx = await resolveContext({ userId: admin.id, tenantId: tenant.id, requestId: "r6" });
    expect(ctx?.actorType).toBe("platform");
    expect(ctx?.membershipId).toBeNull();
    const perms = ctx!.subject.assignments.flatMap((a) => a.permissions);
    expect(perms.every((p) => p.endsWith(":read"))).toBe(true);
  });

  it("enforces segregation of duties and audits overrides in the same transaction", async () => {
    const ctx = (await resolveContext({ userId: user.id, tenantId: tenant.id, requestId: "r7" }))!;
    await expect(
      withTenant({ tenantId: tenant.id, userId: user.id }, (tx) =>
        enforceSod(tx, ctx, {
          rule: "task_owner_reviewer",
          conflictingIds: [membershipId],
          entityType: "task",
          entityId: "t1",
        }),
      ),
    ).rejects.toThrow(SodViolationError);

    const withOverride = {
      ...ctx,
      subject: {
        assignments: [
          ...ctx.subject.assignments,
          { roleKey: "x", permissions: ["sod:override"], scopeType: "tenant" as const, scopeId: null },
        ],
      },
    };
    const entityId = uid();
    const result = await withTenant({ tenantId: tenant.id, userId: user.id }, (tx) =>
      enforceSod(tx, withOverride, {
        rule: "control_owner_evidence_review",
        conflictingIds: [membershipId],
        entityType: "evidence",
        entityId,
        overrideReason: "Sole reviewer available; approved by CRO",
      }),
    );
    expect(result.overridden).toBe(true);
    const row = await db("owner").auditLog.findFirstOrThrow({ where: { tenantId: tenant.id, entityId } });
    expect(row).toMatchObject({
      action: "sod.override",
      reason: "Sole reviewer available; approved by CRO",
      metadata: { rule: "control_owner_evidence_review" },
    });
  });
});

afterAll(async () => {
  await disconnectAll();
});
