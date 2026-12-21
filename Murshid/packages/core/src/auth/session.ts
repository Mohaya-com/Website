import { db } from "@murshid/db";
import { config } from "../config";
import { getAuth } from "./instance";
import { recordAuthEvent } from "./events";
import { sessionState } from "./session-policy";

export interface AuthSession {
  sessionId: string;
  userId: string;
  user: {
    id: string;
    email: string;
    name: string;
    locale: string | null;
    /** "classic" or "motion" (ADR 0030); null until the user chooses. */
    theme: string | null;
    twoFactorEnabled: boolean;
  };
  createdAt: Date;
  /** Last activity before this request (Better Auth slides the expiry on activity). */
  lastActivityAt: Date;
}

/**
 * Reads the signed-in session from request headers and applies the platform idle and absolute
 * timeouts. Expired sessions are deleted and recorded. Refreshes the idle expiry afterwards.
 */
export async function getAuthSession(headers: Headers): Promise<AuthSession | null> {
  const cfg = config();
  const auth = getAuth();
  const current = await auth.api.getSession({ headers, query: { disableRefresh: true } });
  if (!current) return null;
  const { session, user } = current;
  const state = sessionState(
    { createdAt: new Date(session.createdAt), expiresAt: new Date(session.expiresAt) },
    { idleMinutes: cfg.SESSION_IDLE_MINUTES, absoluteMinutes: cfg.SESSION_ABSOLUTE_MINUTES },
  );
  if (!state.valid) {
    await expireSession(session.id, user.id, state.reason);
    return null;
  }
  // Slide the idle expiry (Better Auth writes at most once per updateAge).
  if (Date.now() - state.lastActivityAt.getTime() >= 60_000) await auth.api.getSession({ headers });
  return {
    sessionId: session.id,
    userId: user.id,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      locale: ((user as Record<string, unknown>).locale as string | null | undefined) ?? null,
      theme: ((user as Record<string, unknown>).theme as string | null | undefined) ?? null,
      twoFactorEnabled: Boolean((user as Record<string, unknown>).twoFactorEnabled),
    },
    createdAt: new Date(session.createdAt),
    lastActivityAt: state.lastActivityAt,
  };
}

/** Applies a tenant's stricter idle timeout; returns false (and ends the session) when exceeded. */
export async function checkTenantIdle(
  session: AuthSession,
  tenantIdleMinutes: number | null,
  tenantId: string,
): Promise<boolean> {
  if (!tenantIdleMinutes) return true;
  if (Date.now() - session.lastActivityAt.getTime() < tenantIdleMinutes * 60_000) return true;
  await expireSession(session.sessionId, session.userId, "idle", tenantId);
  return false;
}

async function expireSession(
  sessionId: string,
  userId: string,
  reason: "idle" | "absolute",
  tenantId?: string,
) {
  await db("app").session.deleteMany({ where: { id: sessionId } });
  await recordAuthEvent({ userId, action: "auth.session_expired", metadata: { reason }, tenantId });
}

/** Ends every session of a user (role change, suspension, password reset). */
export async function revokeUserSessions(userId: string): Promise<number> {
  const result = await db("app").session.deleteMany({ where: { userId } });
  return result.count;
}
