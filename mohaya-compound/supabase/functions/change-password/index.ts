import { handleChangePassword } from "../_shared/change-password.ts";
import { serve } from "../_shared/serve.ts";
import { anonClient, callerClient, serviceClient } from "../_shared/supabase.ts";

serve(async (body, req) => {
  const auth = req.headers.get("authorization") ?? "";
  const hasBearer = auth.startsWith("Bearer ");
  const svc = serviceClient();
  return handleChangePassword(body, hasBearer, {
    async caller() {
      const { data, error } = await callerClient(auth).auth.getUser(auth.slice(7));
      if (error || !data.user?.email) return null;
      return { id: data.user.id, email: data.user.email };
    },
    async rateLimit(bucket, max, windowSeconds) {
      const { data, error } = await svc.rpc("rate_limit_hit", { p_bucket: bucket, p_max: max, p_window_seconds: windowSeconds });
      if (error) throw new Error("rate limit unavailable");
      return data === true;
    },
    async verifyPassword(email, password) {
      const anon = anonClient();
      const { data, error } = await anon.auth.signInWithPassword({ email, password });
      if (error || !data.session) return false;
      // Revoke only the check's own session; the user's real sessions stay signed in.
      await anon.auth.signOut({ scope: "local" });
      return true;
    },
    async updatePassword(userId, password) {
      const { error } = await svc.auth.admin.updateUserById(userId, { password });
      if (error) throw new Error("password update failed");
    },
    async audit(userId) {
      await svc.rpc("log_password_change", { p_user: userId });
    },
  });
});
