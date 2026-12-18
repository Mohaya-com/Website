/**
 * Session timeouts (docs/ARCHITECTURE.md §6). Better Auth enforces the platform idle timeout by
 * sliding `expiresAt` forward on activity; this module adds the absolute lifetime and a
 * stricter per-tenant idle timeout. Pure, so the rules are unit-tested.
 */
export interface SessionTimes {
  createdAt: Date;
  expiresAt: Date;
}

export interface SessionPolicy {
  /** Platform idle timeout: Better Auth's expiresIn. */
  idleMinutes: number;
  absoluteMinutes: number;
  /** A tenant may only shorten the idle timeout. */
  tenantIdleMinutes?: number | null;
}

export type SessionState =
  | { valid: true; lastActivityAt: Date; idleExpiresAt: Date; absoluteExpiresAt: Date }
  | { valid: false; reason: "idle" | "absolute" };

const MINUTE = 60_000;

export function sessionState(
  session: SessionTimes,
  policy: SessionPolicy,
  now: Date = new Date(),
): SessionState {
  const absoluteExpiresAt = new Date(session.createdAt.getTime() + policy.absoluteMinutes * MINUTE);
  if (now.getTime() >= absoluteExpiresAt.getTime()) return { valid: false, reason: "absolute" };
  // Better Auth sets expiresAt = last refresh + idle timeout.
  const lastActivityAt = new Date(session.expiresAt.getTime() - policy.idleMinutes * MINUTE);
  const idle = Math.min(policy.idleMinutes, policy.tenantIdleMinutes ?? Number.POSITIVE_INFINITY);
  const idleExpiresAt = new Date(lastActivityAt.getTime() + idle * MINUTE);
  if (now.getTime() >= idleExpiresAt.getTime()) return { valid: false, reason: "idle" };
  return {
    valid: true,
    lastActivityAt,
    idleExpiresAt: idleExpiresAt < absoluteExpiresAt ? idleExpiresAt : absoluteExpiresAt,
    absoluteExpiresAt,
  };
}
