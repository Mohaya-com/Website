import { handleRegister } from "../_shared/register.ts";
import { serve } from "../_shared/serve.ts";
import { errorCode, serviceClient } from "../_shared/supabase.ts";
import { config } from "../_shared/env.ts";

serve(async (body, _req, ip) => {
  const svc = serviceClient();
  return handleRegister(body, ip, {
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
    async registerResident(a) {
      const { error } = await svc.rpc("register_resident", {
        p_user_id: a.userId, p_compound_slug: config.compoundSlug(), p_villa_number: a.villaNumber,
        p_full_name: a.fullName, p_mobile: a.mobile, p_national_id_hmac: a.idHmac,
        p_national_id_cipher: a.idCipher, p_national_id_last4: a.idLast4,
      });
      if (error) throw new Error(errorCode(error));
    },
    randomId: () => crypto.randomUUID(),
    hmacKey: config.hmacKey(),
    encKey: config.encKey(),
  });
});
