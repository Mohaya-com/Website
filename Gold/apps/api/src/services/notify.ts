/** إنشاء إشعار: يُحفظ في صندوق الجهاز، ويُبث فوراً للاتصالات المفتوحة. */
import { and, eq } from 'drizzle-orm';
import type { Ctx } from '../context';
import { notifications } from '../db/schema';
import { notifyBus, type NotificationEvent } from './bus';

export interface NewNotification {
  kind: string;
  title: string;
  body: string;
  url?: string | null;
  /** يمنع تكرار الإشعار نفسه للجهاز (مثل حدث واحد أو حركة حادة واحدة). */
  dedupeKey?: string;
}

type Sender = (ctx: Ctx, deviceId: string, n: NotificationEvent) => Promise<void>;
const senders: Sender[] = [];

/** قنوات إضافية (مثل Web Push) تُسجَّل عند الإقلاع. */
export function addNotificationSender(s: Sender) {
  senders.push(s);
}

export async function createNotification(ctx: Ctx, deviceId: string, n: NewNotification): Promise<NotificationEvent | null> {
  if (n.dedupeKey) {
    const dup = await ctx.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.deviceId, deviceId), eq(notifications.dedupeKey, n.dedupeKey)))
      .limit(1);
    if (dup.length) return null;
  }
  const [row] = await ctx.db
    .insert(notifications)
    .values({ deviceId, kind: n.kind, title: n.title, body: n.body, url: n.url ?? null, dedupeKey: n.dedupeKey ?? null, createdAt: new Date(ctx.clock.now()) })
    .returning();
  const ev: NotificationEvent = { id: row!.id, kind: row!.kind, title: row!.title, body: row!.body, url: row!.url, createdAt: row!.createdAt.toISOString() };
  notifyBus.emit(deviceId, ev);
  for (const s of senders) await s(ctx, deviceId, ev).catch(() => {});
  return ev;
}
