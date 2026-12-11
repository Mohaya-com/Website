import { handleCreateStaff } from "../_shared/create-staff.ts";
import { serve } from "../_shared/serve.ts";
import { callerClient, errorCode, serviceClient } from "../_shared/supabase.ts";

serve(async (body, req) => {
  const auth = req.headers.get("authorization") ?? "";
  const hasBearer = auth.startsWith("Bearer ");
  const caller = hasBearer ? callerClient(auth) : null;
  const svc = serviceClient();
  return handleCreateStaff(body, hasBearer, {
    async callerContext() {
      const { data: who, error } = await caller!.auth.getUser(auth.slice(7));
      if (error || !who.user) return null;
      const { data: ctx } = await caller!.rpc("my_context");
      return ctx ? { memberships: ctx.memberships ?? [], aal: ctx.aal } : null;
    },
    async rateLimit(bucket, max, windowSeconds) {
      const { data, error } = await svc.rpc("rate_limit_hit", { p_bucket: bucket, p_max: max, p_window_seconds: windowSeconds });
      if (error) throw new Error("rate limit unavailable");
      return data === true;
    },
    async createAuthUser(email, password) {
      const { data, error } = await svc.auth.admin.createUser({ email, password, email_confirm: true });
      if (error || !data.user) throw new Error("auth user creation failed");
      return data.user.id;
    },
    async deleteAuthUser(id) {
      await svc.auth.admin.deleteUser(id);
    },
    async createProfile(a) {
      const { error } = await caller!.rpc("create_staff_profile", {
        p_user_id: a.userId, p_compound: a.compoundId, p_role: a.role, p_full_name: a.fullName,
        p_username: a.username, p_employee_id: a.employeeId, p_mobile: a.mobile,
      });
      if (error) throw new Error(error.code === "23505" ? "23505" : errorCode(error));
    },
    randomId: () => crypto.randomUUID(),
  });
});
