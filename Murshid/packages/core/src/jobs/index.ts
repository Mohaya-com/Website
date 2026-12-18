import { db, withTenant } from "@murshid/db";
import { newId } from "@murshid/shared";
import { logger } from "../logger";

export interface OutboxMessage {
  id: string;
  tenantId: string | null;
  type: string;
  payload: unknown;
  attempts: number;
  createdAt: Date;
}

export interface RelayResult {
  claimed: number;
  published: number;
  failed: number;
}

/** Retry delay after a failed publish: 5 s, 10 s, 20 s … capped at one hour. */
export function retryDelaySeconds(attempts: number): number {
  return Math.min(5 * 2 ** Math.max(0, attempts - 1), 3600);
}

/**
 * Moves committed outbox events to the queue. Events are claimed with a lease (SKIP LOCKED),
 * so several workers can run; publish must be idempotent on the event id because an event can
 * be delivered again if a worker dies between publish and complete.
 */
export async function relayOutbox(
  publish: (message: OutboxMessage) => Promise<void>,
  options: { limit?: number; leaseSeconds?: number } = {},
): Promise<RelayResult> {
  const rows = await db("app").$queryRaw<
    Array<{
      id: string;
      tenant_id: string | null;
      type: string;
      payload: unknown;
      attempts: number;
      created_at: Date;
    }>
  >`SELECT id, tenant_id, type, payload, attempts, created_at FROM app.outbox_claim(${options.limit ?? 50}::int, ${options.leaseSeconds ?? 300}::int)`;
  const done: string[] = [];
  let failed = 0;
  for (const r of rows) {
    const message: OutboxMessage = {
      id: r.id,
      tenantId: r.tenant_id,
      type: r.type,
      payload: r.payload,
      attempts: r.attempts,
      createdAt: r.created_at,
    };
    try {
      await publish(message);
      done.push(r.id);
    } catch (error) {
      failed += 1;
      const text = error instanceof Error ? error.message : String(error);
      logger().warn(
        { outboxId: r.id, type: r.type, attempts: r.attempts, err: text },
        "outbox publish failed",
      );
      await db("app")
        .$executeRaw`SELECT app.outbox_fail(${r.id}::uuid, ${text}, ${retryDelaySeconds(r.attempts)}::int)`;
    }
  }
  if (done.length) await db("app").$executeRaw`SELECT app.outbox_complete(${done}::uuid[])`;
  return { claimed: rows.length, published: done.length, failed };
}

export interface ChainCheck {
  tenantId: string;
  checked: number;
  firstBrokenId: string | null;
}

/**
 * Recomputes every active tenant's audit hash chain (nightly job). A broken chain is logged as
 * an error and raises an `audit.chain_broken` outbox event for the security team.
 */
export async function verifyAllAuditChains(): Promise<ChainCheck[]> {
  const tenants = await db("app").$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM app.system_active_tenant_ids() AS id`;
  const results: ChainCheck[] = [];
  for (const { id } of tenants) {
    const result = await withTenant({ tenantId: id, actorType: "system" }, async (tx) => {
      const [row] = await tx.$queryRaw<
        Array<{ checked: bigint; first_broken_id: bigint | null }>
      >`SELECT * FROM app.audit_verify()`;
      const check: ChainCheck = {
        tenantId: id,
        checked: Number(row?.checked ?? 0),
        firstBrokenId: row?.first_broken_id?.toString() ?? null,
      };
      if (check.firstBrokenId) {
        await tx.outboxEvent.create({
          data: {
            id: newId(),
            tenantId: id,
            type: "audit.chain_broken",
            payload: { firstBrokenId: check.firstBrokenId, checked: check.checked },
          },
        });
      }
      return check;
    });
    if (result.firstBrokenId) logger().error(result, "audit hash chain broken");
    results.push(result);
  }
  return results;
}
