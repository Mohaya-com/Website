import { auditEvent, db, withTenant, type DbContext, type Tx, type TxOptions } from "@murshid/db";
import {
  BREAK_GLASS_PERMISSIONS,
  can,
  isPermission,
  parseTenantSettings,
  SYSTEM_ROLES,
  type Assignment,
  type LocalizedText,
  type Permission,
  type ResourceScope,
  type Subject,
  type SystemRoleKey,
  type TenantSettings,
} from "@murshid/shared";
import { ForbiddenError } from "../errors";

/** Who is acting, in which tenant, with which rights. Built once per request or job. */
export interface RequestContext {
  requestId: string;
  userId: string;
  tenantId: string;
  tenant: { id: string; slug: string; name: LocalizedText };
  /** NULL when a platform administrator works under a break-glass grant. */
  membershipId: string | null;
  subject: Subject;
  settings: TenantSettings;
  actorType: "user" | "platform";
  breakGlassGrantId: string | null;
  privileged: boolean;
  clientIp?: string | null;
  userAgent?: string | null;
}

export interface ContextRequest {
  userId: string;
  tenantId: string;
  requestId: string;
  clientIp?: string | null;
  userAgent?: string | null;
}

export function toDbContext(ctx: RequestContext): DbContext {
  return {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    actorType: ctx.actorType,
    requestId: ctx.requestId,
    clientIp: ctx.clientIp,
    userAgent: ctx.userAgent,
  };
}

/** Runs `fn` in a transaction under this context's tenant, user and request. */
export function withContext<T>(
  ctx: RequestContext,
  fn: (tx: Tx) => Promise<T>,
  options?: TxOptions,
): Promise<T> {
  return withTenant(toDbContext(ctx), fn, options);
}

export function hasPermission(
  ctx: RequestContext,
  permission: Permission,
  resource?: ResourceScope,
): boolean {
  return can(ctx.subject, permission, resource);
}

export function requirePermission(
  ctx: RequestContext,
  permission: Permission,
  resource?: ResourceScope,
): void {
  if (!can(ctx.subject, permission, resource)) throw new ForbiddenError(permission);
}

/** Permissions of a role. System roles take theirs from the code catalogue, so upgrades need no data migration. */
export function rolePermissions(role: {
  key: string;
  isSystem: boolean;
  permissions: readonly string[];
}): Permission[] {
  if (role.isSystem && role.key in SYSTEM_ROLES)
    return [...SYSTEM_ROLES[role.key as SystemRoleKey].permissions];
  return role.permissions.filter(isPermission);
}

export async function loadAssignments(tx: Tx, membershipId: string): Promise<Assignment[]> {
  const rows = await tx.roleAssignment.findMany({
    where: { membershipId },
    include: { role: { select: { key: true, isSystem: true, permissions: true } } },
  });
  return rows.map((r) => ({
    roleKey: r.role.key,
    permissions: rolePermissions(r.role),
    scopeType: r.scopeType,
    scopeId: r.scopeId,
  }));
}

/**
 * Builds the context for a signed-in user in a tenant. Returns null when the user has no active
 * membership there (and no active break-glass grant), or the tenant is not active.
 */
export async function resolveContext(req: ContextRequest): Promise<RequestContext | null> {
  const base: DbContext = {
    tenantId: req.tenantId,
    userId: req.userId,
    requestId: req.requestId,
    clientIp: req.clientIp,
    userAgent: req.userAgent,
  };
  const found = await withTenant(base, async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: req.tenantId } });
    if (!tenant || tenant.status !== "active") return null;
    const membership = await tx.tenantMembership.findFirst({
      where: { tenantId: req.tenantId, userId: req.userId, status: "active" },
      select: { id: true },
    });
    if (membership)
      return {
        tenant,
        membershipId: membership.id,
        assignments: await loadAssignments(tx, membership.id),
        grantId: null,
      };
    const [grant] = await tx.$queryRaw<Array<{ id: string | null }>>`
      SELECT app.active_break_glass(${req.userId}::uuid, ${req.tenantId}::uuid) AS id`;
    if (!grant?.id) return null;
    const assignment: Assignment = {
      roleKey: "break_glass",
      permissions: BREAK_GLASS_PERMISSIONS,
      scopeType: "tenant",
      scopeId: null,
    };
    return { tenant, membershipId: null, assignments: [assignment], grantId: grant.id };
  });
  if (!found) return null;
  const privileged = found.assignments.some(
    (a) => a.roleKey in SYSTEM_ROLES && SYSTEM_ROLES[a.roleKey as SystemRoleKey].privileged,
  );
  return {
    requestId: req.requestId,
    userId: req.userId,
    tenantId: found.tenant.id,
    tenant: { id: found.tenant.id, slug: found.tenant.slug, name: found.tenant.name as LocalizedText },
    membershipId: found.membershipId,
    subject: { assignments: found.assignments },
    settings: parseTenantSettings(found.tenant.settings),
    actorType: found.grantId ? "platform" : "user",
    breakGlassGrantId: found.grantId,
    privileged,
    clientIp: req.clientIp,
    userAgent: req.userAgent,
  };
}

export interface TenantChoice {
  tenantId: string;
  slug: string;
  name: LocalizedText;
  membershipId: string;
  isExternal: boolean;
  isDemo: boolean;
}

/** Tenants the user can switch to: their own active memberships (own_memberships policy). */
export async function listUserTenants(userId: string): Promise<TenantChoice[]> {
  return withTenant({ tenantId: null, userId }, async (tx) => {
    const memberships = await tx.tenantMembership.findMany({
      where: { userId, status: "active", tenant: { status: "active" } },
      include: { tenant: { select: { id: true, slug: true, name: true, settings: true } } },
      orderBy: { createdAt: "asc" },
    });
    return memberships.map((m) => ({
      tenantId: m.tenant.id,
      slug: m.tenant.slug,
      name: m.tenant.name as LocalizedText,
      membershipId: m.id,
      isExternal: m.isExternal,
      isDemo: parseTenantSettings(m.tenant.settings).isDemo,
    }));
  });
}

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const rows = await db("app").$queryRaw<
    Array<{ ok: boolean }>
  >`SELECT app.is_platform_admin(${userId}::uuid) AS ok`;
  return rows[0]?.ok ?? false;
}

/** Records a service-level event in the context's tenant audit chain. */
export function audit(tx: Tx, ctx: RequestContext, event: Parameters<typeof auditEvent>[2]): Promise<bigint> {
  return auditEvent(tx, ctx.tenantId, event);
}

/** Display names for memberships, for "who did this" labels. */
export async function membershipNames(tx: Tx, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await tx.tenantMembership.findMany({
    where: { id: { in: wanted } },
    select: { id: true, user: { select: { name: true } } },
  });
  return new Map(rows.map((r) => [r.id, r.user.name]));
}
