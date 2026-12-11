import { fail } from "../_shared/http.ts";
import { handleDeliveryWorker } from "../_shared/delivery-worker.ts";
import { serve } from "../_shared/serve.ts";
import { callerClient, errorCode } from "../_shared/supabase.ts";
import { config } from "../_shared/env.ts";

// Guard-only: protected identity lookup and delivery-worker registration.
serve(async (body, req) => {
  const auth = req.headers.get("authorization");
  if (!auth?.startsWith("Bearer ")) return fail(401, "UNAUTHENTICATED");
  const caller = callerClient(auth);
  return handleDeliveryWorker(body, {
    async rpc(name, args) {
      const { data, error } = await caller.rpc(name, args);
      return { data, code: error ? errorCode(error) : null };
    },
    hmacKey: config.hmacKey,
    encKey: config.encKey(),
  });
});
