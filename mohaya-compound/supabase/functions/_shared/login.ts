import { fail, type HandlerResult } from "./http.ts";
import { loginSchema, type Role } from "./schemas.ts";

export interface SessionTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at?: number;
}

export interface LoginDeps {
  rateLimit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
  resetRateLimit(bucket: string): Promise<void>;
  resolve(role: Role, identifier: string): Promise<{ user_id: string; email: string; status: string } | null>;
  signIn(email: string, password: string): Promise<SessionTokens | null>;
  signOut(accessToken: string): Promise<void>;
  randomId(): string;
}

export const LOGIN_LIMITS = {
  perIp: { max: 20, windowSeconds: 15 * 60 },
  perAccount: { max: 5, windowSeconds: 15 * 60 },
};

/**
 * Login by villa number / employee ID / username.
 * - Unknown account and wrong password return the SAME error, and both run a password check
 *   (against a non-existent internal address when unknown) so timing is similar.
 * - Account state (pending / rejected / suspended) is only revealed after a correct password.
 * - The password is never logged or echoed.
 */
export async function handleLogin(raw: unknown, ip: string, deps: LoginDeps): Promise<HandlerResult> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) return fail(400, "INVALID_INPUT");
  const { role, identifier, password } = parsed.data;

  const accountBucket = `login:acct:${role}:${identifier.toLowerCase()}`;
  const ipOk = await deps.rateLimit(`login:ip:${ip}`, LOGIN_LIMITS.perIp.max, LOGIN_LIMITS.perIp.windowSeconds);
  const acctOk = await deps.rateLimit(accountBucket, LOGIN_LIMITS.perAccount.max, LOGIN_LIMITS.perAccount.windowSeconds);
  if (!ipOk || !acctOk) return fail(429, "RATE_LIMITED");

  const account = await deps.resolve(role, identifier);
  if (!account) {
    // Equalise timing with a real password check that cannot succeed.
    await deps.signIn(`${deps.randomId()}@accounts.mohaya.invalid`, password);
    return fail(401, "INVALID_CREDENTIALS");
  }

  const session = await deps.signIn(account.email, password);
  if (!session) return fail(401, "INVALID_CREDENTIALS");

  if (account.status !== "active") {
    await deps.signOut(session.access_token);
    const code = account.status === "pending" ? "ACCOUNT_PENDING" : account.status === "rejected" ? "ACCOUNT_REJECTED" : "ACCOUNT_SUSPENDED";
    return fail(403, code);
  }

  await deps.resetRateLimit(accountBucket);
  return {
    status: 200,
    body: {
      session: {
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_in: session.expires_in,
        expires_at: session.expires_at,
      },
      role,
      mfa_required: role === "ADMIN",
    },
  };
}
