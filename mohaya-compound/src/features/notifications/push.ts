import { supabase } from "@/services/supabase";

/**
 * Web Push on this device. Falls back to in-app notifications (realtime + polling) when:
 * the browser has no Push API, iOS Safari is not running the installed app, the user blocked
 * notifications, or the server has no VAPID key configured.
 */
export type PushState = "unsupported" | "needs-install" | "default" | "denied" | "subscribed" | "unconfigured";

// The VAPID public key is served by the backend (it is public by design; the private key never leaves it).
let vapidKey: Promise<string> | null = null;
function vapidPublicKey(): Promise<string> {
  vapidKey ??= Promise.resolve(supabase().rpc("push_public_key"))
    .then(({ data }) => (typeof data === "string" ? data : ""))
    .catch(() => "");
  return vapidKey;
}

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  if (!(await vapidPublicKey())) return "unconfigured";
  if (isIos() && !isStandalone()) return "needs-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "subscribed" : "default";
}

function keyToBytes(base64url: string) {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function enablePush(): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "default";
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(await vapidPublicKey()) }));
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error } = await supabase().rpc("save_push_subscription", {
    p_endpoint: json.endpoint, p_p256dh: json.keys.p256dh, p_auth: json.keys.auth, p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) {
    await sub.unsubscribe();
    throw new Error("PUSH_SAVE_FAILED");
  }
  return "subscribed";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase().rpc("delete_push_subscription", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  return "default";
}
