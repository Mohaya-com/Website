import { db, withTenant } from "@murshid/db";
import { keyRing, rewrap, type KeyRing } from "./index";

export interface RotationResult {
  active: string;
  /** Secrets now wrapped under the active key. */
  rewrapped: number;
  /** Secrets that already were. */
  current: number;
  /** Secrets wrapped under keys that are still in use (none once rotation finishes). */
  remaining: Record<string, number>;
  /** Connections whose secret could not be re-wrapped (its key is missing from the ring). */
  failed: Array<{ connectionId: string; tenantId: string; error: string }>;
}

/**
 * Re-wraps every integration secret's data key under the active key (docs/ops/KEY-ROTATION.md).
 * The secrets themselves are not decrypted and re-encrypted, only their data keys, so the run is
 * quick and a secret never exists in clear outside one unwrap. Each tenant's changes are one
 * transaction with a reason in the audit log (the secret column itself is redacted there).
 * Safe to run again: secrets already under the active key are left alone.
 */
export async function rotateSecrets(keys: KeyRing | null = keyRing()): Promise<RotationResult> {
  if (!keys) throw new Error("SECRETS_KEYRING is not set");
  const rows = await db("owner").integrationConnection.findMany({
    select: { id: true, tenantId: true, secret: true, secretKeyId: true },
    orderBy: { tenantId: "asc" },
  });
  const byTenant = new Map<string, typeof rows>();
  for (const r of rows) if (r.secret) byTenant.set(r.tenantId, [...(byTenant.get(r.tenantId) ?? []), r]);
  const result: RotationResult = { active: keys.active, rewrapped: 0, current: 0, remaining: {}, failed: [] };
  for (const [tenantId, list] of byTenant) {
    const stale = list.filter((r) => r.secretKeyId !== keys.active || (r.secret as { kid?: string }).kid !== keys.active);
    result.current += list.length - stale.length;
    if (!stale.length) continue;
    // Unwrap first, outside the transaction: a secret whose key is missing is reported and the
    // tenant's other secrets still move.
    const updates: Array<{ id: string; envelope: ReturnType<typeof rewrap> }> = [];
    for (const r of stale) {
      try {
        updates.push({ id: r.id, envelope: rewrap(r.secret, keys) });
      } catch (error) {
        result.failed.push({ connectionId: r.id, tenantId, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (!updates.length) continue;
    await withTenant(
      { tenantId, actorType: "system" },
      async (tx) => {
        for (const u of updates) await tx.integrationConnection.update({ where: { id: u.id }, data: { secret: u.envelope, secretKeyId: u.envelope.kid } });
      },
      { role: "owner", reason: `secrets: re-wrapped under key ${keys.active}` },
    );
    result.rewrapped += updates.length;
  }
  const after = await db("owner").integrationConnection.groupBy({ by: ["secretKeyId"], where: { secretKeyId: { not: null } }, _count: true });
  for (const g of after) if (g.secretKeyId && g.secretKeyId !== keys.active) result.remaining[g.secretKeyId] = g._count;
  return result;
}
