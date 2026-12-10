/**
 * Web Push: اشتراكات المتصفح وإرسال الإشعار لكل اشتراكات الجهاز.
 * يعمل فقط عند ضبط مفاتيح VAPID في البيئة (pnpm --filter @meyar/api vapid يولّدها).
 */
import { desc, eq } from 'drizzle-orm';
import { sendNotification } from 'web-push';
import type { Ctx } from '../context';
import { pushSubscriptions } from '../db/schema';
import { ensureDevice, HttpError } from './devices';
import { addNotificationSender } from './notify';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** دالة الإرسال (قابلة للاستبدال في الاختبارات). ترمي خطأً فيه statusCode عند رفض الخدمة. */
export type PushSend = (sub: PushTarget, payload: string, opts: { TTL: number }) => Promise<unknown>;

export function pushKey(ctx: Ctx): string | null {
  return ctx.env.VAPID_PUBLIC_KEY && ctx.env.VAPID_PRIVATE_KEY ? ctx.env.VAPID_PUBLIC_KEY : null;
}

export async function subscribe(ctx: Ctx, deviceId: string, sub: PushTarget): Promise<void> {
  if (!pushKey(ctx)) throw new HttpError(503, 'إشعارات Push غير مفعّلة على هذا الخادم');
  await ensureDevice(ctx, deviceId);
  const now = new Date(ctx.clock.now());
  await ctx.db
    .insert(pushSubscriptions)
    .values({ endpoint: sub.endpoint, deviceId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, createdAt: now })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { deviceId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, createdAt: now } });
  // نُبقي أحدث الاشتراكات فقط لكل جهاز
  const rows = await ctx.db
    .select({ endpoint: pushSubscriptions.endpoint })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.deviceId, deviceId))
    .orderBy(desc(pushSubscriptions.createdAt));
  for (const r of rows.slice(ctx.cfg.app.alerts.pushMaxPerDevice)) await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, r.endpoint));
}

export async function unsubscribe(ctx: Ctx, deviceId: string, endpoint: string): Promise<void> {
  const [row] = await ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
  if (row && row.deviceId === deviceId) await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
}

/**
 * يسجّل قناة Push لهذا السياق. يعيد دالة الإيقاف، أو null إن لم تُضبط المفاتيح.
 * الاشتراك الذي ترفضه الخدمة بـ 404 أو 410 (انتهى أو أُلغي) يُحذف.
 */
export function startPush(ctx: Ctx, opts: { send?: PushSend; onError?: (err: unknown) => void } = {}): (() => void) | null {
  const pub = pushKey(ctx);
  if (!pub && !opts.send) return null;
  const vapidDetails = pub ? { subject: ctx.env.VAPID_SUBJECT, publicKey: pub, privateKey: ctx.env.VAPID_PRIVATE_KEY! } : undefined;
  const send: PushSend = opts.send ?? ((sub, payload, o) => sendNotification(sub, payload, { ...o, vapidDetails, urgency: 'high', timeout: ctx.env.FETCH_TIMEOUT_MS }));
  return addNotificationSender(ctx, async (ctx, deviceId, n) => {
    const subs = await ctx.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.deviceId, deviceId));
    if (!subs.length) return;
    const payload = JSON.stringify({ id: n.id, kind: n.kind, title: n.title, body: n.body, url: n.url });
    const TTL = Math.round(ctx.cfg.app.alerts.pushTtlMinutes * 60);
    await Promise.all(
      subs.map(async (s) => {
        try {
          await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL });
        } catch (err) {
          const code = (err as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await ctx.db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint));
          else opts.onError?.(err);
        }
      }),
    );
  });
}
