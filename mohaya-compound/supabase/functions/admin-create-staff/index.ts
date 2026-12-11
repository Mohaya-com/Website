import { fail } from "../_shared/http.ts";
import { createStaffSchema, firstIssue } from "../_shared/schemas.ts";
import { serve } from "../_shared/serve.ts";
import { callerClient, errorCode, serviceClient } from "../_shared/supabase.ts";

// Admin-only: create a security guard or administrator account.
// Authorization is decided by the database (create_staff_profile runs with the caller's JWT,
// and requires an active, MFA-verified admin of the compound).
serve(async (body, req) => {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return fail(401, "UNAUTHENTICATED");

  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) return fail(400, firstIssue(parsed.error));
  const d = parsed.data;

  const caller = callerClient(auth);
  const { data: who, error: whoErr } = await caller.auth.getUser(auth.slice(7));
  if (whoErr || !who.user) return fail(401, "UNAUTHENTICATED");

  // Cheap pre-check so non-admins can't create orphan auth users; the RPC re-checks inside the transaction.
  const { data: ctx } = await caller.rpc("my_context");
  const isAdmin = (ctx?.memberships ?? []).some((m: { role: string; compound_id: string }) => m.role === "ADMIN" && m.compound_id === d.compoundId);
  if (!isAdmin || ctx?.aal !== "aal2") return fail(403, "FORBIDDEN");

  const svc = serviceClient();
  const { data: created, error: createErr } = await svc.auth.admin.createUser({
    email: `${crypto.randomUUID()}@accounts.mohaya.invalid`, password: d.password, email_confirm: true,
  });
  if (createErr || !created.user) return fail(500, "CREATE_FAILED");

  const { error } = await caller.rpc("create_staff_profile", {
    p_user_id: created.user.id, p_compound: d.compoundId, p_role: d.role, p_full_name: d.fullName,
    p_username: d.username, p_employee_id: d.employeeId || null, p_mobile: d.mobile,
  });
  if (error) {
    await svc.auth.admin.deleteUser(created.user.id);
    const code = errorCode(error);
    if (/duplicate key|profiles_username_key|profiles_employee_id_key/.test(code)) return fail(409, "USERNAME_TAKEN");
    return fail(code === "FORBIDDEN" ? 403 : 400, code);
  }
  return { status: 201, body: { id: created.user.id } };
});
