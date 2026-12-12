import { handleLogin } from "../_shared/login.ts";
import { serve } from "../_shared/serve.ts";
import { anonClient, serviceClient } from "../_shared/supabase.ts";
import { config } from "../_shared/env.ts";

serve(async (body, _req, ip) => {
  const svc = serviceClient();
  return handleLogin(body, ip, {
    async rateLimit(bucket, max, windowSeconds) {
      const { data, error } = await svc.rpc("rate_limit_hit", { p_bucket: bucket, p_max: max, p_window_seconds: windowSeconds });
      if (error) throw new Error("rate limit unavailable");
      return data === true;
    },
    async resetRateLimit(bucket) {
      await svc.rpc("rate_limit_reset", { p_bucket: bucket });
    },
    async resolve(role, identifier) {
      const { data, error } = await svc.rpc("resolve_login", { p_compound_slug: config.compoundSlug(), p_role: role, p_identifier: identifier });
      if (error) throw new Error("resolve failed");
      return (data as { user_id: string; email: string; status: string }[])[0] ?? null;
    },
    async signIn(email, password) {
      const { data, error } = await anonClient().auth.signInWithPassword({ email, password });
      if (error || !data.session) return null;
      return data.session;
    },
    async signOut(accessToken) {
      await svc.auth.admin.signOut(accessToken, "global");
    },
    randomId: () => crypto.randomUUID(),
  });
});
