/**
 * Web Push: اشتراكات المتصفح وإرسال الإشعار لكل اشتراكات الجهاز.
 * المفاتيح من البيئة إن ضُبطت، وإلا يولّدها الخادم في الوضع الحي مرة ويحفظها في القاعدة (انظر resolveVapid).
 */
import { desc, eq } from 'drizzle-orm';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import type { Ctx } from '../context';
import type { Db } from '../db';
import { appSettings, pushSubscriptions } from '../db/schema';
import type { Env } from '../env';
import { ensureDevice, HttpError } from './devices';
import { addNotificationSender } from './notify';

export interface PushTarget {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** دالة الإرسال (قابلة للاستبدال في الاختبارات). ترمي خطأً فيه statusCode عند رفض الخدمة. */
export type PushSend = (sub: PushTarget, payload: string, opts: { TTL: number }) => Promise<unknown>;

export interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const VAPID_SETTING = 'vapid';

/**
 * مفاتيح VAPID: من البيئة إن ضُبط المفتاحان. وإلا، في الوضع الحي، تُقرأ من القاعدة أو تُولَّد مرة وتُحفظ فيها،
 * فتبقى ثابتة ما بقيت القاعدة (الاشتراكات مرتبطة بالمفتاح العام). وضع العينة بلا مفاتيح البيئة يعمل دون Push.
 */
export async function resolveVapid(env: Env, db: Db): Promise<Vapid | null> {
  const subject = env.VAPID_SUBJECT || env.RENDER_EXTERNAL_URL || 'mailto:admin@example.com';
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject };
  if (env.DATA_MODE !== 'live') return null;
  const read = async () => (await db.select().from(appSettings).where(eq(appSettings.key, VAPID_SETTING)))[0]?.value as Omit<Vapid, 'subject'> | undefined;
  let keys = await read();
  if (!keys) {
    // إن سبقتنا نسخة أخرى من الخادم تبقى مفاتيحها
    await db.insert(appSettings).values({ key: VAPID_SETTING, value: generateVAPIDKeys() }).onConflictDoNothing();
    keys = await read();
  }
  return keys ? { publicKey: keys.publicKey, privateKey: keys.privateKey, subject } : null;
}

export function pushKey(ctx: Ctx): string | null {
  return ctx.vapid?.publicKey ?? null;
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
  if (!ctx.vapid && !opts.send) return null;
  const vapidDetails = ctx.vapid ?? undefined;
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
