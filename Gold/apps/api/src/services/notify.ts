/** إنشاء إشعار: يُحفظ في صندوق الجهاز، ويُبث فوراً للاتصالات المفتوحة، ثم للقنوات الإضافية (Web Push). */
import { and, desc, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { NotificationDTO, NotificationsDTO } from '@meyar/core';
import type { Ctx } from '../context';
import { notifications } from '../db/schema';
import { notifyBus, type NotificationEvent } from './bus';
import { unreadCount } from './devices';

export interface NewNotification {
  kind: string;
  title: string;
  body: string;
  url?: string | null;
  /** يمنع تكرار الإشعار نفسه للجهاز (مثل حدث واحد أو حركة حادة واحدة). */
  dedupeKey?: string;
}

export type Sender = (ctx: Ctx, deviceId: string, n: NotificationEvent) => Promise<void>;
const senders = new WeakMap<Ctx, Sender[]>();

/** قنوات إضافية (مثل Web Push) تُسجَّل عند الإقلاع لكل سياق. يعيد دالة الإلغاء. */
export function addNotificationSender(ctx: Ctx, s: Sender): () => void {
  const list = senders.get(ctx) ?? [];
  list.push(s);
  senders.set(ctx, list);
  return () => {
    const i = list.indexOf(s);
    if (i >= 0) list.splice(i, 1);
  };
}

export async function createNotification(ctx: Ctx, deviceId: string, n: NewNotification): Promise<NotificationEvent | null> {
  // الفهرس الفريد (المفتاح + الجهاز) يجعل منع التكرار ذرياً
  const [row] = await ctx.db
    .insert(notifications)
    .values({ deviceId, kind: n.kind, title: n.title, body: n.body, url: n.url ?? null, dedupeKey: n.dedupeKey ?? null, createdAt: new Date(ctx.clock.now()) })
    .onConflictDoNothing({ target: [notifications.dedupeKey, notifications.deviceId] })
    .returning();
  if (!row) return null;
  const ev: NotificationEvent = { id: row.id, kind: row.kind, title: row.title, body: row.body, url: row.url, createdAt: row.createdAt.toISOString() };
  notifyBus.emit(deviceId, ev);
  for (const s of senders.get(ctx) ?? []) await s(ctx, deviceId, ev).catch(() => {});
  return ev;
}

/** الأجهزة التي وصلها إشعار بهذا المفتاح من قبل (لتجنب التكرار عند البث لكل الأجهزة). */
export async function devicesWithKey(ctx: Ctx, dedupeKey: string): Promise<Set<string>> {
  const rows = await ctx.db.select({ d: notifications.deviceId }).from(notifications).where(eq(notifications.dedupeKey, dedupeKey));
  return new Set(rows.map((r) => r.d));
}

/** آخر الإشعارات للجهاز مع عدد غير المقروء. */
export async function inbox(ctx: Ctx, deviceId: string | null): Promise<NotificationsDTO> {
  if (!deviceId) return { items: [], unread: 0 };
  const rows = await ctx.db
    .select()
    .from(notifications)
    .where(eq(notifications.deviceId, deviceId))
    .orderBy(desc(notifications.createdAt), desc(notifications.seq))
    .limit(ctx.cfg.app.alerts.inboxLimit);
  const items: NotificationDTO[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    url: r.url,
    createdAt: r.createdAt.toISOString(),
    read: r.readAt !== null,
  }));
  return { items, unread: await unreadCount(ctx, deviceId) };
}

/** تعليم إشعارات الجهاز كمقروءة (كلها أو المحددة). */
export async function markRead(ctx: Ctx, deviceId: string, ids?: string[]): Promise<number> {
  const conds = [eq(notifications.deviceId, deviceId), isNull(notifications.readAt)];
  if (ids) {
    const valid = ids.filter((id) => /^[0-9a-f-]{36}$/.test(id));
    if (!valid.length) return unreadCount(ctx, deviceId);
    conds.push(inArray(notifications.id, valid));
  }
  await ctx.db.update(notifications).set({ readAt: new Date(ctx.clock.now()) }).where(and(...conds));
  return unreadCount(ctx, deviceId);
}

/** حذف الإشعارات الأقدم من مدة الاحتفاظ. */
export async function pruneNotifications(ctx: Ctx): Promise<void> {
  const cutoff = new Date(ctx.clock.now() - ctx.cfg.app.alerts.inboxKeepDays * 86400_000);
  await ctx.db.delete(notifications).where(lt(notifications.createdAt, cutoff));
}
