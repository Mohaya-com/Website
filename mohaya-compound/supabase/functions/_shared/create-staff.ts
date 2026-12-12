import { fail, type HandlerResult } from "./http.ts";
import { createStaffSchema, firstIssue } from "./schemas.ts";

export interface CreateStaffDeps {
  /** Verifies the bearer token; returns the caller's context (memberships + aal) or null. */
  callerContext(): Promise<{ memberships: { role: string; compound_id: string }[]; aal: string } | null>;
  rateLimit(bucket: string, max: number, windowSeconds: number): Promise<boolean>;
  createAuthUser(email: string, password: string): Promise<string>;
  deleteAuthUser(id: string): Promise<void>;
  /** Runs create_staff_profile WITH THE CALLER'S JWT, so the database decides authorization. */
  createProfile(args: { userId: string; compoundId: string; role: string; fullName: string; username: string; employeeId: string | null; mobile: string | null }): Promise<void>;
  randomId(): string;
}

/** Codes from create_staff_profile that are safe to return. */
const PASS_THROUGH = new Set(["FORBIDDEN", "INVALID_ROLE", "NOT_FOUND"]);

// Admin-only: create a security guard or administrator account.
export async function handleCreateStaff(raw: unknown, hasBearer: boolean, deps: CreateStaffDeps): Promise<HandlerResult> {
  if (!hasBearer) return fail(401, "UNAUTHENTICATED");
  const parsed = createStaffSchema.safeParse(raw);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const d = parsed.data;

  const ctx = await deps.callerContext();
  if (!ctx) return fail(401, "UNAUTHENTICATED");
  // Cheap pre-check so non-admins can't create orphan auth users; the RPC re-checks inside the transaction.
  const isAdmin = ctx.memberships.some((m) => m.role === "ADMIN" && m.compound_id === d.compoundId);
  if (!isAdmin || ctx.aal !== "aal2") return fail(403, "FORBIDDEN");
  if (!(await deps.rateLimit(`create-staff:${d.compoundId}`, 30, 60 * 60))) return fail(429, "RATE_LIMITED");

  const userId = await deps.createAuthUser(`${deps.randomId()}@accounts.mohaya.invalid`, d.password);
  try {
    await deps.createProfile({
      userId, compoundId: d.compoundId, role: d.role, fullName: d.fullName,
      username: d.username, employeeId: d.employeeId || null, mobile: d.mobile,
    });
  } catch (e) {
    await deps.deleteAuthUser(userId);
    const code = e instanceof Error ? e.message : "";
    if (/duplicate key|profiles_username_key|profiles_employee_id_key|23505/.test(code)) return fail(409, "USERNAME_TAKEN");
    if (PASS_THROUGH.has(code)) return fail(code === "FORBIDDEN" ? 403 : 400, code);
    return fail(500, "CREATE_FAILED");
  }
  return { status: 201, body: { id: userId } };
}
