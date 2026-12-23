import { buildIcs } from "@murshid/integrations";
import { withTenant, type Tx } from "@murshid/db";
import {
  channelsFor,
  EXTERNAL_CHANNELS,
  isLocale,
  isNotificationType,
  localParts,
  newId,
  notificationText,
  NOTIFICATION_TYPES,
  parseTenantSettings,
  taskRef,
  zonedInstant,
  localDate,
  addDays,
  type ExternalChannel,
  type Locale,
  type NotificationPayload,
  type NotificationType,
} from "@murshid/shared";
import { z } from "zod";
import { mailer, teamsChannelFor } from "../channels";
import { config } from "../config";
import { requirePermission, withContext, type RequestContext } from "../context";
import { ValidationError } from "../errors";
import { logger } from "../logger";
import { renderNotificationEmail, type EmailContent } from "./email";
import { publishLive } from "./live";

export { renderLayout, renderNotificationEmail, escapeHtml, type EmailContent } from "./email";
export { subscribeLive, publishLive, closeLive, type LiveEvent } from "./live";

/**
 * Notifications (docs/ARCHITECTURE.md §15). Services call `notify()` inside their transaction:
 * it writes the in-app rows and an outbox event. The worker then schedules email and Teams
 * deliveries by each person's preferences and quiet hours, sends them once (idempotency key),
 * and publishes a live update for open browser tabs.
 */

export const NOTIFICATIONS_CREATED = "notifications.created";
const MAX_ATTEMPTS = 5;

export interface NotifyInput {
  type: NotificationType;
  recipientIds: ReadonlyArray<string | null | undefined>;
  payload: NotificationPayload;
  /** Same key + same person = one notification, however often the event fires. */
  dedupeKey?: string;
  /** The person acting; they are not notified about their own action. */
  actorId?: string | null;
}

/** Writes in-app notifications and queues their delivery. Returns how many people were notified. */
export async function notify(tx: Tx, tenantId: string, input: NotifyInput): Promise<number> {
  const wanted = [...new Set(input.recipientIds.filter((id): id is string => !!id && id !== input.actorId))];
  if (!wanted.length) return 0;
  const active = await tx.tenantMembership.findMany({
    where: { id: { in: wanted }, status: "active" },
    select: { id: true },
  });
  if (!active.length) return 0;
  const rows = active.map((m) => ({
    id: newId(),
    tenantId,
    membershipId: m.id,
    type: input.type,
    payload: input.payload as object,
    dedupeKey: input.dedupeKey ?? null,
  }));
  const created = await tx.notification.createMany({ data: rows, skipDuplicates: true });
  if (created.count) {
    await tx.outboxEvent.create({
      data: { id: newId(), tenantId, type: NOTIFICATIONS_CREATED, payload: { ids: rows.map((r) => r.id) } },
    });
  }
  return created.count;
}

// ---------------------------------------------------------------------------------------------
// Quiet hours

/**
 * When an email or Teams message may go out: now, or the end of the person's quiet hours.
 * The window may wrap midnight (22:00–07:00).
 */
export function afterQuietHours(
  now: Date,
  quietStart: number | null,
  quietEnd: number | null,
  timeZone: string,
): Date {
  if (quietStart == null || quietEnd == null || quietStart === quietEnd) return now;
  const p = localParts(now, timeZone);
  const minute = p.hour * 60 + p.minute;
  const wraps = quietStart > quietEnd;
  const inside = wraps ? minute >= quietStart || minute < quietEnd : minute >= quietStart && minute < quietEnd;
  if (!inside) return now;
  const today = localDate(now, timeZone);
  const endDay = wraps && minute >= quietStart ? addDays(today, 1) : today;
  return zonedInstant(endDay, quietEnd, timeZone);
}

// ---------------------------------------------------------------------------------------------
// Delivery (worker)

function systemContext(tenantId: string) {
  return { tenantId, actorType: "system" as const };
}

/** Plans the email and Teams deliveries for newly created notifications, then sends what is due. */
export async function scheduleDeliveries(tenantId: string, notificationIds: string[]): Promise<number> {
  const planned = await withTenant(systemContext(tenantId), async (tx) => {
    const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
    const tz = parseTenantSettings(tenant?.settings).timeZone;
    const notifications = await tx.notification.findMany({
      where: { id: { in: notificationIds } },
      select: { id: true, membershipId: true, type: true },
    });
    const memberships = [...new Set(notifications.map((n) => n.membershipId))];
    const settings = await tx.notificationSetting.findMany({ where: { membershipId: { in: memberships } } });
    const byMember = new Map(settings.map((s) => [s.membershipId, s]));
    const now = new Date();
    const rows = notifications.flatMap((n) => {
      if (!isNotificationType(n.type)) return [];
      const s = byMember.get(n.membershipId);
      const notBefore = afterQuietHours(now, s?.quietStart ?? null, s?.quietEnd ?? null, tz);
      return channelsFor(n.type, s?.channels as Record<string, unknown> | undefined).map((channel) => ({
        id: newId(),
        tenantId,
        notificationId: n.id,
        membershipId: n.membershipId,
        channel,
        kind: n.type,
        idempotencyKey: `n:${n.id}:${channel}`,
        notBefore,
      }));
    });
    if (rows.length) await tx.notificationDelivery.createMany({ data: rows, skipDuplicates: true });
    const unread = await Promise.all(
      memberships.map(async (m) => ({
        m,
        count: await tx.notification.count({ where: { membershipId: m, readAt: null } }),
      })),
    );
    return { count: rows.length, unread };
  });
  for (const { m, count } of planned.unread) {
    await publishLive(m, { kind: "notification", unread: count }).catch((err: Error) =>
      logger().warn({ err: err.message }, "live publish failed"),
    );
  }
  await sendDueDeliveries(tenantId);
  return planned.count;
}

export interface SendResult {
  sent: number;
  failed: number;
  skipped: number;
}

/** Sends pending deliveries whose time has come. Safe to run from several workers (SKIP LOCKED). */
export async function sendDueDeliveries(tenantId: string, limit = 25): Promise<SendResult> {
  const result: SendResult = { sent: 0, failed: 0, skipped: 0 };
  const appUrl = config().APP_URL;
  await withTenant(
    systemContext(tenantId),
    async (tx) => {
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.notification_delivery
         WHERE status = 'pending' AND not_before <= now()
         ORDER BY not_before LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      if (!due.length) return;
      const deliveries = await tx.notificationDelivery.findMany({ where: { id: { in: due.map((d) => d.id) } } });
      const notifications = await tx.notification.findMany({
        where: { id: { in: deliveries.map((d) => d.notificationId).filter((x): x is string => !!x) } },
      });
      const byId = new Map(notifications.map((n) => [n.id, n]));
      const people = await recipients(tx, deliveries.map((d) => d.membershipId));
      for (const d of deliveries) {
        const n = d.notificationId ? byId.get(d.notificationId) : undefined;
        const person = people.get(d.membershipId);
        if (!n || !isNotificationType(n.type) || !person) {
          await tx.notificationDelivery.update({
            where: { id: d.id },
            data: { status: "skipped", lastError: "Nothing to send: the notification or recipient is gone" },
          });
          result.skipped += 1;
          continue;
        }
        const payload = n.payload as unknown as NotificationPayload;
        try {
          if (d.channel === "email") {
            const send = mailer();
            if (!send) {
              await tx.notificationDelivery.update({
                where: { id: d.id },
                data: { status: "skipped", lastError: "SMTP is not configured" },
              });
              result.skipped += 1;
              continue;
            }
            const content = renderNotificationEmail(n.type, payload, person.locale, appUrl);
            await send.send({
              to: person.email,
              subject: content.subject,
              html: content.html,
              text: content.text,
              deliveryId: d.id,
              attachments: icsFor(n.type, payload, n.id, appUrl, person.locale),
            });
            await tx.notificationDelivery.update({
              where: { id: d.id },
              data: { status: "sent", sentAt: new Date(), subject: content.subject, attempts: { increment: 1 }, lastError: null },
            });
          } else {
            const teams = await teamsChannelFor(tx, tenantId);
            if (!teams) {
              await tx.notificationDelivery.update({
                where: { id: d.id },
                data: { status: "skipped", lastError: "Teams is not connected for this tenant" },
              });
              result.skipped += 1;
              continue;
            }
            const { title, body } = notificationText(n.type, payload, person.locale);
            await teams.channel.send(person.email, {
              title,
              text: body,
              link: `${appUrl}${payload.link}`,
              rtl: person.locale === "ar",
              actionLabel: person.locale === "ar" ? "فتح في كيوبترا" : "Open in QuPetra",
              ...(teams.mention ? { recipientName: person.name ?? person.email } : {}),
            });
            await tx.notificationDelivery.update({
              where: { id: d.id },
              data: { status: "sent", sentAt: new Date(), subject: title, attempts: { increment: 1 }, lastError: null },
            });
          }
          result.sent += 1;
        } catch (error) {
          const attempts = d.attempts + 1;
          const message = error instanceof Error ? error.message : String(error);
          await tx.notificationDelivery.update({
            where: { id: d.id },
            data: {
              attempts,
              lastError: message.slice(0, 2000),
              status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
              notBefore: new Date(Date.now() + Math.min(60 * 2 ** attempts, 3600) * 1000),
            },
          });
          logger().warn({ deliveryId: d.id, channel: d.channel, attempts, err: message }, "delivery failed");
          result.failed += 1;
        }
      }
    },
    { timeoutMs: 120_000 },
  );
  return result;
}

function icsFor(
  type: NotificationType,
  payload: NotificationPayload,
  notificationId: string,
  appUrl: string,
  locale: Locale,
): Array<{ filename: string; content: string; contentType: string }> | undefined {
  if (type === "itsm.cab_scheduled" && payload.startsAt && payload.endsAt && payload.recordRef) {
    return [
      {
        filename: `${payload.recordRef}.ics`,
        contentType: "text/calendar; charset=utf-8; method=PUBLISH",
        content: buildIcs({
          // One calendar entry per meeting: a rescheduling email replaces it.
          uid: `${payload.link.split("/").pop() ?? notificationId}@murshid`,
          start: new Date(payload.startsAt),
          end: new Date(payload.endsAt),
          summary: `${payload.recordRef} ${payload.recordTitle ?? ""}`.trim(),
          location: payload.location,
          url: `${appUrl}${payload.link}`,
          sequence: Math.floor(Date.now() / 1000),
        }),
      },
    ];
  }
  if ((type !== "task.assigned" && type !== "task.review_assigned") || !payload.dueDate || !payload.taskNumber) return undefined;
  const ref = taskRef(payload.taskNumber);
  const title = payload.taskTitle ? (payload.taskTitle[locale] || payload.taskTitle.ar || payload.taskTitle.en) : "";
  return [
    {
      filename: `${ref}.ics`,
      contentType: "text/calendar; charset=utf-8; method=PUBLISH",
      content: buildIcs({
        // One calendar entry per task: a later assignment email replaces it.
        uid: `${payload.link.split("/").pop() ?? notificationId}@murshid`,
        date: payload.dueDate,
        summary: `${ref} ${title}`.trim(),
        url: `${appUrl}${payload.link}`,
        sequence: Math.floor(Date.now() / 1000),
      }),
    },
  ];
}

interface Recipient {
  email: string;
  name: string;
  locale: Locale;
}

async function recipients(tx: Tx, membershipIds: string[]): Promise<Map<string, Recipient>> {
  const rows = await tx.tenantMembership.findMany({
    where: { id: { in: [...new Set(membershipIds)] }, status: "active" },
    select: { id: true, user: { select: { email: true, name: true, locale: true } } },
  });
  return new Map(
    rows.map((r) => [
      r.id,
      { email: r.user.email, name: r.user.name, locale: isLocale(r.user.locale) ? r.user.locale : "ar" },
    ]),
  );
}

/**
 * Sends one email that is not a notification (the weekly digest) at most once per key. A
 * failed attempt can be retried by calling again with the same key.
 */
export async function deliverDirectEmail(
  tenantId: string,
  input: { membershipId: string; kind: string; idempotencyKey: string; render: (r: Recipient) => EmailContent },
): Promise<"sent" | "already_sent" | "skipped" | "failed"> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const existing = await tx.notificationDelivery.findUnique({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing && (existing.status === "sent" || existing.status === "skipped")) return "already_sent" as const;
      const id = existing?.id ?? newId();
      if (!existing) {
        await tx.notificationDelivery.create({
          data: {
            id,
            tenantId,
            membershipId: input.membershipId,
            channel: "email",
            kind: input.kind,
            idempotencyKey: input.idempotencyKey,
          },
        });
      }
      await tx.$queryRaw`SELECT id FROM app.notification_delivery WHERE id = ${id}::uuid FOR UPDATE`;
      const person = (await recipients(tx, [input.membershipId])).get(input.membershipId);
      const send = mailer();
      if (!person || !send) {
        await tx.notificationDelivery.update({
          where: { id },
          data: { status: "skipped", lastError: person ? "SMTP is not configured" : "Recipient is not active" },
        });
        return "skipped" as const;
      }
      const content = input.render(person);
      try {
        await send.send({ to: person.email, subject: content.subject, html: content.html, text: content.text, deliveryId: id });
        await tx.notificationDelivery.update({
          where: { id },
          data: { status: "sent", sentAt: new Date(), subject: content.subject, attempts: { increment: 1 }, lastError: null },
        });
        return "sent" as const;
      } catch (error) {
        await tx.notificationDelivery.update({
          where: { id },
          data: {
            status: "failed",
            attempts: { increment: 1 },
            lastError: (error instanceof Error ? error.message : String(error)).slice(0, 2000),
          },
        });
        return "failed" as const;
      }
    },
    { timeoutMs: 60_000 },
  );
}

// ---------------------------------------------------------------------------------------------
// Reading (web)

export interface NotificationView {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: Date;
}

export async function listNotifications(
  ctx: RequestContext,
  locale: Locale,
  options: { unreadOnly?: boolean; limit?: number } = {},
): Promise<{ items: NotificationView[]; unread: number }> {
  if (!ctx.membershipId) return { items: [], unread: 0 };
  const membershipId = ctx.membershipId;
  return withContext(ctx, async (tx) => {
    const rows = await tx.notification.findMany({
      where: { membershipId, ...(options.unreadOnly ? { readAt: null } : {}) },
      orderBy: { createdAt: "desc" },
      take: Math.min(options.limit ?? 50, 200),
    });
    const unread = await tx.notification.count({ where: { membershipId, readAt: null } });
    const items = rows.flatMap((r) => {
      if (!isNotificationType(r.type)) return [];
      const payload = r.payload as unknown as NotificationPayload;
      const { title, body } = notificationText(r.type, payload, locale);
      return [{ id: r.id, type: r.type, title, body, link: payload.link, read: !!r.readAt, createdAt: r.createdAt }];
    });
    return { items, unread };
  });
}

export async function unreadCount(ctx: RequestContext): Promise<number> {
  if (!ctx.membershipId) return 0;
  const membershipId = ctx.membershipId;
  return withContext(ctx, (tx) => tx.notification.count({ where: { membershipId, readAt: null } }));
}

/** Marks the given notifications (or all of them) as read. Only the person's own. */
export async function markRead(ctx: RequestContext, ids?: string[]): Promise<number> {
  if (!ctx.membershipId) return 0;
  const membershipId = ctx.membershipId;
  const result = await withContext(ctx, (tx) =>
    tx.notification.updateMany({
      where: { membershipId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    }),
  );
  return result.count;
}

// ---------------------------------------------------------------------------------------------
// Preferences

export interface NotificationSettingsView {
  channels: Record<NotificationType, ExternalChannel[]>;
  quietStart: number | null;
  quietEnd: number | null;
  weeklyDigest: boolean;
  emailConfigured: boolean;
  teamsMode: "webhook" | "stub" | "off";
}

export async function getNotificationSettings(ctx: RequestContext): Promise<NotificationSettingsView> {
  const membershipId = ctx.membershipId;
  const row = membershipId
    ? await withContext(ctx, (tx) => tx.notificationSetting.findUnique({ where: { membershipId } }))
    : null;
  const chosen = row?.channels as Record<string, unknown> | undefined;
  const cfg = config();
  return {
    channels: Object.fromEntries(NOTIFICATION_TYPES.map((t) => [t, channelsFor(t, chosen)])) as Record<
      NotificationType,
      ExternalChannel[]
    >,
    quietStart: row?.quietStart ?? null,
    quietEnd: row?.quietEnd ?? null,
    weeklyDigest: row?.weeklyDigest ?? true,
    emailConfigured: !!cfg.SMTP_HOST,
    teamsMode: cfg.TEAMS_MODE,
  };
}

export const NotificationSettingsSchema = z
  .object({
    channels: z.partialRecord(z.enum(NOTIFICATION_TYPES), z.array(z.enum(EXTERNAL_CHANNELS)).max(2)),
    quietStart: z.number().int().min(0).max(1439).nullable(),
    quietEnd: z.number().int().min(0).max(1439).nullable(),
    weeklyDigest: z.boolean(),
  })
  .refine((v) => (v.quietStart == null) === (v.quietEnd == null), "Quiet hours need a start and an end");

export async function updateNotificationSettings(
  ctx: RequestContext,
  raw: z.input<typeof NotificationSettingsSchema>,
): Promise<void> {
  if (!ctx.membershipId) throw new ValidationError("Only tenant members have notification settings");
  const input = NotificationSettingsSchema.parse(raw);
  const membershipId = ctx.membershipId;
  await withContext(ctx, (tx) =>
    tx.notificationSetting.upsert({
      where: { membershipId },
      create: { membershipId, tenantId: ctx.tenantId, ...input, channels: input.channels },
      update: { ...input, channels: input.channels },
    }),
  );
}

/** For the delivery log on the admin page and tests. */
export async function recentDeliveries(ctx: RequestContext, limit = 50) {
  requirePermission(ctx, "audit:read");
  return withContext(ctx, (tx) =>
    tx.notificationDelivery.findMany({ orderBy: { createdAt: "desc" }, take: Math.min(limit, 200) }),
  );
}
