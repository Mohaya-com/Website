// Web Push sender. Called by pg_net (insert trigger + 1-minute cron) with a shared secret header.
// Deploy with verify_jwt = false: the caller is the database, authenticated by x-dispatch-secret.
// The secret and VAPID keys live in the database (service-role-only RPCs); keys are generated on first run.
import webpush from "npm:web-push@3.6.7";
import { serviceClient } from "../_shared/supabase.ts";
import { dispatch, safeEqual, type ClaimedPush } from "../_shared/push.ts";

// Apple's push service rejects VAPID tokens whose subject isn't a real https URL or mailto
// (".invalid" addresses get HTTP 403 BadJwtToken), so fall back to the site's own https origin.
function siteSubject(): string {
  const origin = (Deno.env.get("ALLOWED_ORIGINS") ?? "").split(",").map((o) => o.trim()).find((o) => o.startsWith("https://"));
  return origin || "https://supabase.com";
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "METHOD_NOT_ALLOWED" });
  const db = serviceClient();
  const { data: cfg, error: cfgErr } = await db.rpc("push_config");
  let c = (cfg ?? {}) as Record<string, string>;
  if (cfgErr || !c.push_dispatch_secret) return json(503, { error: "NOT_CONFIGURED" });
  if (!safeEqual(req.headers.get("x-dispatch-secret") ?? "", c.push_dispatch_secret)) return json(401, { error: "UNAUTHENTICATED" });

  if (!c.vapid_public_key || !c.vapid_private_key) {
    // First run: create the VAPID key pair here so the private key never leaves the backend.
    const keys = webpush.generateVAPIDKeys();
    await db.rpc("store_vapid_keys", { p_public: keys.publicKey, p_private: keys.privateKey });
    const again = await db.rpc("push_config");
    c = (again.data ?? {}) as Record<string, string>;
    if (!c.vapid_public_key || !c.vapid_private_key) return json(503, { error: "NOT_CONFIGURED" });
  }

  const vapid = { pub: c.vapid_public_key, priv: c.vapid_private_key, subject: c.vapid_subject || siteSubject() };
  let sent = 0, failed = 0, rounds = 0;

  // Drain a few batches per call; the cron picks up anything left.
  while (rounds++ < 5) {
    const { data, error } = await db.rpc("claim_push_batch", { p_limit: 50 });
    if (error) return json(500, { error: "CLAIM_FAILED" });
    const items = (data ?? []) as ClaimedPush[];
    if (items.length === 0) break;

    const results = await dispatch(items, async (sub, payload) => {
      const details = webpush.generateRequestDetails(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        { vapidDetails: { subject: vapid.subject, publicKey: vapid.pub, privateKey: vapid.priv }, TTL: 3600, urgency: "high" },
      );
      const res = await fetch(details.endpoint, {
        method: details.method,
        headers: details.headers as Record<string, string>,
        body: details.body as Uint8Array,
      });
      await res.body?.cancel();
      return res.status;
    });
    const { error: doneErr } = await db.rpc("complete_push_batch", { p_results: results });
    if (doneErr) return json(500, { error: "COMPLETE_FAILED" });
    sent += results.filter((r) => r.ok).length;
    failed += results.filter((r) => !r.ok).length;
  }
  // Counts only: no endpoints or content in logs.
  return json(200, { sent, failed });
});
