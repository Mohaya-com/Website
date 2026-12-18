import { db, withTenant } from "@murshid/db";
import { newId } from "@murshid/shared";
import { logger } from "../logger";
import { recordAuthEvent } from "./events";
import { emailInDomains, rolesFromGroups } from "./sso-mapping";

export interface JitInput {
  userId: string;
  email: string;
  providerId: string;
  groups: unknown;
}

export interface JitResult {
  tenantId: string;
  membershipId: string;
  roleKeys: string[];
  created: boolean;
}

/**
 * Just-in-time provisioning after an SSO sign-in: ensures an active membership in the tenant
 * that owns the provider and syncs SSO-sourced role assignments with the IdP's group claims.
 * Manually granted roles are never touched.
 */
export async function provisionSsoUser(input: JitInput): Promise<JitResult | null> {
  const [config] = await db("app").$queryRaw<
    Array<{
      tenant_id: string;
      group_role_map: Record<string, string>;
      jit_default_role_key: string | null;
      email_domains: string[];
    }>
  >`SELECT * FROM app.sso_provider_tenant(${input.providerId})`;
  if (!config) {
    logger().warn(
      { providerId: input.providerId },
      "SSO sign-in for a provider with no enabled tenant configuration",
    );
    return null;
  }
  if (config.email_domains.length > 0 && !emailInDomains(input.email, config.email_domains)) {
    logger().warn(
      { providerId: input.providerId },
      "SSO email outside the tenant's domains; not provisioned",
    );
    return null;
  }
  const tenantId = config.tenant_id;
  const roleKeys = rolesFromGroups(input.groups, config.group_role_map ?? {}, config.jit_default_role_key);
  const result = await withTenant({ tenantId, userId: input.userId, actorType: "system" }, async (tx) => {
    let membership = await tx.tenantMembership.findFirst({ where: { tenantId, userId: input.userId } });
    const created = !membership;
    if (!membership) {
      membership = await tx.tenantMembership.create({
        data: { id: newId(), tenantId, userId: input.userId },
      });
    }
    const roles = await tx.role.findMany({
      where: { key: { in: roleKeys }, OR: [{ tenantId }, { tenantId: null }] },
      select: { id: true, key: true, tenantId: true },
    });
    // A tenant's own role with the same key wins over the system role.
    const roleIds = new Map<string, string>();
    for (const r of roles) if (!roleIds.has(r.key) || r.tenantId) roleIds.set(r.key, r.id);
    const wanted = new Set(roleIds.values());
    const current = await tx.roleAssignment.findMany({
      where: { membershipId: membership.id, source: "sso", scopeType: "tenant" },
      select: { id: true, roleId: true },
    });
    const have = new Set(current.map((a) => a.roleId));
    const toRemove = current.filter((a) => !wanted.has(a.roleId)).map((a) => a.id);
    if (toRemove.length > 0) await tx.roleAssignment.deleteMany({ where: { id: { in: toRemove } } });
    for (const roleId of wanted) {
      if (have.has(roleId)) continue;
      const exists = await tx.roleAssignment.findFirst({
        where: { membershipId: membership.id, roleId, scopeType: "tenant", scopeId: null },
      });
      if (!exists) {
        await tx.roleAssignment.create({
          data: {
            id: newId(),
            tenantId,
            membershipId: membership.id,
            roleId,
            scopeType: "tenant",
            scopeId: null,
            source: "sso",
          },
        });
      }
    }
    return { tenantId, membershipId: membership.id, roleKeys: [...roleIds.keys()].sort(), created };
  });
  if (result.created) {
    await recordAuthEvent({
      userId: input.userId,
      tenantId,
      action: "auth.jit_provisioned",
      metadata: { providerId: input.providerId, roles: result.roleKeys },
    });
  }
  return result;
}
