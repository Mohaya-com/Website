import { z } from "zod";
import { fail, type HandlerResult } from "./http.ts";
import { firstIssue, passwordSchema } from "./schemas.ts";

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1, "CURRENT_REQUIRED").max(200), newPassword: passwordSchema })
  .refine((d) => d.currentPassword !== d.newPassword, { message: "SAME_PASSWORD" });

export const CHANGE_PASSWORD_LIMIT = { max: 5, windowSeconds: 15 * 60 } as const;

export interface ChangePasswordDeps {
  /** Verifies the bearer token; returns the signed-in user (id + sign-in email) or null. */
  caller(): Promise<{ id: string; email: string } | null>;
  rateLimit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
  /** True when the password is correct. Must not leave a usable session behind. */
  verifyPassword(email: string, password: string): Promise<boolean>;
  updatePassword(userId: string, password: string): Promise<void>;
  audit(userId: string): Promise<void>;
}

// Self-service password change. The current password is checked on the server, so a stolen
// session alone can't take over the account. Passwords are never logged.
export async function handleChangePassword(raw: unknown, hasBearer: boolean, deps: ChangePasswordDeps): Promise<HandlerResult> {
  if (!hasBearer) return fail(401, "UNAUTHENTICATED");
  const parsed = changePasswordSchema.safeParse(raw);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const who = await deps.caller();
  if (!who) return fail(401, "UNAUTHENTICATED");
  if (!(await deps.rateLimit(`change-password:${who.id}`, CHANGE_PASSWORD_LIMIT.max, CHANGE_PASSWORD_LIMIT.windowSeconds))) {
    return fail(429, "RATE_LIMITED");
  }
  if (!(await deps.verifyPassword(who.email, parsed.data.currentPassword))) return fail(400, "WRONG_PASSWORD");
  await deps.updatePassword(who.id, parsed.data.newPassword);
  await deps.audit(who.id);
  return { status: 200, body: { ok: true } };
}
