import { isIP } from "node:net";
import { db, type DbRole } from "./client";
import type { Prisma, PrismaClient } from "./generated/prisma/client";

export type Tx = Prisma.TransactionClient;
export type ActorType = "user" | "system" | "ai" | "platform";

/** Identity of the caller for one unit of work. Mirrors the app.* transaction settings. */
export interface DbContext {
  /** NULL only for platform-level work that belongs to no tenant. */
  tenantId: string | null;
  userId?: string | null;
  actorType?: ActorType;
  requestId?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
}

export interface TxOptions {
  /** Recorded on every audit row written in this transaction. */
  reason?: string;
  timeoutMs?: number;
  role?: DbRole;
  client?: PrismaClient;
}

/** Sets the transaction-local settings that RLS policies and audit triggers read. */
export async function applyContext(tx: Tx, ctx: DbContext, reason?: string): Promise<void> {
  const ip = ctx.clientIp && isIP(ctx.clientIp) ? ctx.clientIp : "";
  const actor = ctx.actorType ?? (ctx.userId ? "user" : "system");
  await tx.$queryRaw`SELECT
      set_config('app.tenant_id', ${ctx.tenantId ?? ""}, true),
      set_config('app.user_id', ${ctx.userId ?? ""}, true),
      set_config('app.actor_type', ${actor}, true),
      set_config('app.request_id', ${(ctx.requestId ?? "").slice(0, 128)}, true),
      set_config('app.client_ip', ${ip}, true),
      set_config('app.user_agent', ${(ctx.userAgent ?? "").slice(0, 512)}, true),
      set_config('app.audit_reason', ${(reason ?? "").slice(0, 2000)}, true)`;
}

/**
 * Runs `fn` in one transaction with the tenant context applied. Every query of the app role
 * goes through here: without a tenant context, row-level security returns no rows.
 */
export async function withTenant<T>(
  ctx: DbContext,
  fn: (tx: Tx) => Promise<T>,
  options: TxOptions = {},
): Promise<T> {
  const client = options.client ?? db(options.role ?? "app");
  return client.$transaction(
    async (tx) => {
      await applyContext(tx, ctx, options.reason);
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 15_000, maxWait: 5_000 },
  );
}

/** Sets the reason recorded by audit rows for the rest of the transaction. */
export async function setAuditReason(tx: Tx, reason: string): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.audit_reason', ${reason.slice(0, 2000)}, true)`;
}

export interface AuditEventInput {
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  reason?: string | null;
}

/** Records a service-level event (not a row change) in the current tenant's audit chain. */
export async function auditEvent(tx: Tx, tenantId: string | null, event: AuditEventInput): Promise<bigint> {
  const metadata = event.metadata ? JSON.stringify(event.metadata) : null;
  const rows = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT app.audit_event(
      ${tenantId}::uuid, ${event.action}, ${event.entityType ?? null}, ${event.entityId ?? null},
      ${metadata}::jsonb, ${event.reason ?? null}) AS id`;
  return rows[0]!.id;
}
