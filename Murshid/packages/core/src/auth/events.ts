import { auditEvent, db, withTenant } from "@murshid/db";
import { listUserTenants } from "../context";
import { logger } from "../logger";

export interface AuthEventInput {
  userId: string;
  action:
    | "auth.sign_in"
    | "auth.sign_in_failed"
    | "auth.locked_out"
    | "auth.sign_out"
    | "auth.session_expired"
    | "auth.jit_provisioned"
    | "auth.tenant_switched"
    | "auth.mfa_enabled"
    | "auth.mfa_disabled";
  metadata?: Record<string, unknown>;
  clientIp?: string | null;
  userAgent?: string | null;
  /** Only this tenant; default: every tenant the user belongs to. */
  tenantId?: string;
}

/**
 * Writes an authentication event to the audit chain of each tenant the user belongs to.
 * Sign-in happens before a tenant is chosen, and every bank the account can reach should see it.
 */
export async function recordAuthEvent(input: AuthEventInput): Promise<void> {
  try {
    const tenants = input.tenantId
      ? [input.tenantId]
      : (await listUserTenants(input.userId)).map((t) => t.tenantId);
    for (const tenantId of tenants) {
      await withTenant(
        { tenantId, userId: input.userId, clientIp: input.clientIp, userAgent: input.userAgent },
        (tx) =>
          auditEvent(tx, tenantId, {
            action: input.action,
            entityType: "user",
            entityId: input.userId,
            metadata: input.metadata ?? null,
          }),
      );
    }
  } catch (error) {
    // Never fail a sign-in because the audit write failed, but make the failure visible.
    logger().error(
      { err: error, action: input.action, userId: input.userId },
      "failed to write auth audit event",
    );
  }
}

export async function findUserIdByEmail(email: string): Promise<string | null> {
  const user = await db("app").user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true },
  });
  return user?.id ?? null;
}
