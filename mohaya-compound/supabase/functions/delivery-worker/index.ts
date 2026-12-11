import { fail } from "../_shared/http.ts";
import { handleDeliveryWorker } from "../_shared/delivery-worker.ts";
import { serve } from "../_shared/serve.ts";
import { callerClient, errorCode, serviceClient } from "../_shared/supabase.ts";
import { config } from "../_shared/env.ts";

// Guard-only: protected identity lookup and delivery-worker registration.
serve(async (body, req) => {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return fail(401, "UNAUTHENTICATED");
  const caller = callerClient(auth);
  const svc = serviceClient();
  // The gateway verified the JWT (verify_jwt); its subject only names the throttle bucket.
  let sub = "unknown";
  try { sub = JSON.parse(atob(auth.slice(7).split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))).sub ?? "unknown"; } catch { /* keep "unknown" */ }
  return handleDeliveryWorker(body, {
    async rateLimit(bucket, max, windowSeconds) {
      const { data, error } = await svc.rpc("rate_limit_hit", { p_bucket: bucket, p_max: max, p_window_seconds: windowSeconds });
      if (error) throw new Error("rate limit unavailable");
      return data === true;
    },
    callerKey: sub,
    async rpc(name, args) {
      const { data, error } = await caller.rpc(name, args);
      return { data, code: error ? errorCode(error) : null };
    },
    hmacKey: config.hmacKey,
    encKey: config.encKey(),
  });
});
