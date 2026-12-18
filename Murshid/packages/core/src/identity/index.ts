import { newId, SYSTEM_ROLES, type LocalizedText, type Permission, type ScopeType } from "@murshid/shared";
import { z } from "zod";
import { requirePermission, rolePermissions, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";

export interface MemberRow {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  status: "invited" | "active" | "suspended" | "left";
  isExternal: boolean;
  jobTitle: LocalizedText | null;
  department: { id: string; name: LocalizedText } | null;
  roles: Array<{
    assignmentId: string;
    roleKey: string;
    roleName: LocalizedText;
    scopeType: ScopeType;
    scopeId: string | null;
    source: "manual" | "sso";
  }>;
  twoFactorEnabled: boolean;
}

export async function listMembers(
  ctx: RequestContext,
  options: { q?: string; take?: number; skip?: number } = {},
): Promise<{ rows: MemberRow[]; total: number }> {
  requirePermission(ctx, "user:read");
  const q = options.q?.trim();
  const where = {
    status: { not: "left" as const },
    ...(q
      ? {
          user: {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
            ],
          },
        }
      : {}),
  };
  return withContext(ctx, async (tx) => {
    const [rows, total] = await Promise.all([
      tx.tenantMembership.findMany({
        where,
        include: {
          user: { select: { id: true, name: true, email: true, twoFactorEnabled: true } },
          department: { select: { id: true, name: true } },
          roleAssignments: {
            include: { role: { select: { key: true, name: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: { user: { name: "asc" } },
        take: Math.min(options.take ?? 50, 200),
        skip: options.skip ?? 0,
      }),
      tx.tenantMembership.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((m) => ({
        membershipId: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        status: m.status,
        isExternal: m.isExternal,
        jobTitle: (m.jobTitle as LocalizedText | null) ?? null,
        department: m.department ? { id: m.department.id, name: m.department.name as LocalizedText } : null,
        roles: m.roleAssignments.map((a) => ({
          assignmentId: a.id,
          roleKey: a.role.key,
          roleName: a.role.name as LocalizedText,
          scopeType: a.scopeType,
          scopeId: a.scopeId,
          source: a.source,
        })),
        twoFactorEnabled: Boolean(m.user.twoFactorEnabled),
      })),
    };
  });
}

export interface RoleRow {
  id: string;
  key: string;
  name: LocalizedText;
  description: LocalizedText | null;
  isSystem: boolean;
  permissions: Permission[];
  privileged: boolean;
  assignmentCount: number;
}

export async function listRoles(ctx: RequestContext): Promise<RoleRow[]> {
  requirePermission(ctx, "user:read");
  return withContext(ctx, async (tx) => {
    const roles = await tx.role.findMany({ orderBy: [{ isSystem: "desc" }, { key: "asc" }] });
    const counts = await tx.roleAssignment.groupBy({ by: ["roleId"], _count: { _all: true } });
    const byRole = new Map(counts.map((c) => [c.roleId, c._count._all]));
    return roles.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name as LocalizedText,
      description: (r.description as LocalizedText | null) ?? null,
      isSystem: r.isSystem,
      permissions: rolePermissions(r),
      privileged:
        r.isSystem && r.key in SYSTEM_ROLES
          ? SYSTEM_ROLES[r.key as keyof typeof SYSTEM_ROLES].privileged
          : false,
      assignmentCount: byRole.get(r.id) ?? 0,
    }));
  });
}

export interface GroupRow {
  id: string;
  code: string;
  name: LocalizedText;
  kind: "team" | "assignment_group" | "cab" | "pmo" | "committee";
  memberCount: number;
  leads: string[];
}

export async function listGroups(ctx: RequestContext): Promise<GroupRow[]> {
  requirePermission(ctx, "user:read");
  return withContext(ctx, async (tx) => {
    const groups = await tx.group.findMany({
      orderBy: [{ kind: "asc" }, { code: "asc" }],
      include: { members: { include: { membership: { include: { user: { select: { name: true } } } } } } },
    });
    return groups.map((g) => ({
      id: g.id,
      code: g.code,
      name: g.name as LocalizedText,
      kind: g.kind,
      memberCount: g.members.length,
      leads: g.members.filter((m) => m.role === "lead").map((m) => m.membership.user.name),
    }));
  });
}

export async function listDepartments(ctx: RequestContext) {
  requirePermission(ctx, "user:read");
  return withContext(ctx, (tx) =>
    tx.department.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { members: true } } } }),
  );
}

export const AssignRoleSchema = z.object({
  membershipId: z.uuid(),
  roleId: z.uuid(),
  scopeType: z.enum(["tenant", "framework", "domain", "department", "group"]).default("tenant"),
  scopeId: z.uuid().nullable().default(null),
  reason: z.string().trim().min(5).max(500),
});

/** Grants a role. Role changes always carry a reason and are audited by the row trigger. */
export async function assignRole(
  ctx: RequestContext,
  raw: z.input<typeof AssignRoleSchema>,
): Promise<string> {
  requirePermission(ctx, "role:manage");
  const input = AssignRoleSchema.parse(raw);
  if ((input.scopeType === "tenant") !== (input.scopeId === null))
    throw new ValidationError(
      "scopeId is required for a scoped assignment, and not allowed for tenant scope",
    );
  if (input.membershipId === ctx.membershipId) throw new ValidationError("You cannot change your own roles.");
  return withContext(
    ctx,
    async (tx) => {
      const [membership, role] = await Promise.all([
        tx.tenantMembership.findUnique({ where: { id: input.membershipId } }),
        tx.role.findUnique({ where: { id: input.roleId } }),
      ]);
      if (!membership) throw new NotFoundError("Member");
      if (!role) throw new NotFoundError("Role");
      const existing = await tx.roleAssignment.findFirst({
        where: {
          membershipId: input.membershipId,
          roleId: input.roleId,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
        },
      });
      if (existing) return existing.id;
      const id = newId();
      await tx.roleAssignment.create({
        data: {
          id,
          tenantId: ctx.tenantId,
          membershipId: input.membershipId,
          roleId: input.roleId,
          scopeType: input.scopeType,
          scopeId: input.scopeId,
          grantedById: ctx.membershipId,
        },
      });
      return id;
    },
    { reason: input.reason },
  );
}

export async function revokeRole(
  ctx: RequestContext,
  input: { assignmentId: string; reason: string },
): Promise<void> {
  requirePermission(ctx, "role:manage");
  const reason = z.string().trim().min(5).max(500).parse(input.reason);
  await withContext(
    ctx,
    async (tx) => {
      const assignment = await tx.roleAssignment.findUnique({ where: { id: input.assignmentId } });
      if (!assignment) throw new NotFoundError("Role assignment");
      if (assignment.membershipId === ctx.membershipId)
        throw new ValidationError("You cannot change your own roles.");
      await tx.roleAssignment.delete({ where: { id: input.assignmentId } });
    },
    { reason },
  );
}

/**
 * Display names for role-assignment scopes (framework, domain, department, group), keyed by
 * scope id. Domains read as "3.1 IT Governance and Leadership".
 */
export async function scopeLabels(
  ctx: RequestContext,
  scopes: ReadonlyArray<{ scopeType: ScopeType; scopeId: string | null }>,
): Promise<Record<string, LocalizedText>> {
  const ids = (type: ScopeType) => [
    ...new Set(scopes.filter((s) => s.scopeType === type && s.scopeId).map((s) => s.scopeId!)),
  ];
  const [frameworks, domains, departments, groups] = [
    ids("framework"),
    ids("domain"),
    ids("department"),
    ids("group"),
  ];
  if (frameworks.length + domains.length + departments.length + groups.length === 0) return {};
  return withContext(ctx, async (tx) => {
    const out: Record<string, LocalizedText> = {};
    const text = (v: unknown): LocalizedText => {
      const t = (v ?? {}) as Partial<LocalizedText>;
      return { ar: t.ar || t.en || "", en: t.en || t.ar || "" };
    };
    for (const f of await tx.framework.findMany({
      where: { id: { in: frameworks } },
      select: { id: true, code: true },
    }))
      out[f.id] = { ar: f.code, en: f.code };
    for (const d of await tx.frameworkDomain.findMany({
      where: { id: { in: domains } },
      select: { id: true, code: true, title: true },
    })) {
      const title = text(d.title);
      out[d.id] = { ar: `${d.code} ${title.ar}`.trim(), en: `${d.code} ${title.en}`.trim() };
    }
    for (const d of await tx.department.findMany({
      where: { id: { in: departments } },
      select: { id: true, name: true },
    }))
      out[d.id] = text(d.name);
    for (const g of await tx.group.findMany({
      where: { id: { in: groups } },
      select: { id: true, name: true },
    }))
      out[g.id] = text(g.name);
    return out;
  });
}
