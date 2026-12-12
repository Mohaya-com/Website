// Push dispatch logic (pure; the transport is injected so it can be unit-tested).
// Payloads are deliberately generic: no names, villa numbers, references or identity data,
// because push services and lock screens are outside the app's control.

export interface PushSubscriptionRow { endpoint: string; p256dh: string; auth: string }
export interface ClaimedPush {
  id: string;
  attempts: number;
  event: string;
  link: string | null;
  lang: "ar" | "en" | string;
  subscriptions: PushSubscriptionRow[];
}
export interface PushResult { id: string; ok: boolean; error?: string; gone: string[]; delivered: string[] }
export interface PushPayload { title: string; body: string; link: string; tag: string }

type Group = "delivery" | "visitor" | "maintenance" | "account" | "security";

const GROUP: Record<string, Group> = {
  delivery_entered: "delivery", delivery_received: "delivery", delivery_rejected: "security", delivery_exited: "delivery",
  invitation_created: "visitor", invitation_approval_requested: "visitor", visitor_arrived: "visitor", visitor_exited: "visitor",
  visit_overdue: "security",
  maintenance_created: "maintenance", maintenance_accepted: "maintenance", maintenance_scheduled: "maintenance",
  maintenance_completed: "maintenance", maintenance_updated: "maintenance",
  registration_submitted: "account", registration_approved: "account", registration_rejected: "account",
};

const TEXT: Record<"ar" | "en", { title: string } & Record<Group, string>> = {
  ar: {
    title: "المحيا",
    delivery: "لديك تحديث بخصوص توصيل.",
    visitor: "لديك تحديث بخصوص زائر.",
    maintenance: "لديك تحديث بخصوص طلب صيانة.",
    account: "لديك تحديث بخصوص الحساب.",
    security: "تنبيه يحتاج إلى مراجعتك.",
  },
  en: {
    title: "Mohaya",
    delivery: "You have a delivery update.",
    visitor: "You have a visitor update.",
    maintenance: "You have a maintenance update.",
    account: "You have an account update.",
    security: "An alert needs your attention.",
  },
};

export function buildPayload(p: Pick<ClaimedPush, "event" | "link" | "lang">): PushPayload {
  const lang = p.lang === "en" ? "en" : "ar";
  const group = GROUP[p.event] ?? "account";
  const link = p.link && /^\/(?!\/)[A-Za-z0-9/_?=&-]*$/.test(p.link) ? p.link : "/";
  return { title: TEXT[lang].title, body: TEXT[lang][group], link, tag: group };
}

/** Sends one encrypted push. Resolves with the push service HTTP status. */
export type SendFn = (sub: PushSubscriptionRow, payload: string) => Promise<number>;

export async function dispatch(items: ClaimedPush[], send: SendFn): Promise<PushResult[]> {
  const out: PushResult[] = [];
  for (const item of items) {
    const payload = JSON.stringify(buildPayload(item));
    const res: PushResult = { id: item.id, ok: false, gone: [], delivered: [] };
    const errors: string[] = [];
    await Promise.all(item.subscriptions.map(async (s) => {
      try {
        const status = await send(s, payload);
        if (status >= 200 && status < 300) res.delivered.push(s.endpoint);
        else if (status === 404 || status === 410) res.gone.push(s.endpoint);
        else errors.push(`HTTP ${status}`);
      } catch (e) {
        errors.push(e instanceof Error ? e.message.slice(0, 120) : "send failed");
      }
    }));
    // Delivered to at least one device, or every device was gone: nothing left to retry.
    res.ok = res.delivered.length > 0 || (errors.length === 0);
    if (!res.ok) res.error = errors.join("; ").slice(0, 500);
    out.push(res);
  }
  return out;
}

/** Constant-time string comparison for the dispatch secret. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
