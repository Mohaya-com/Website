import { createHash } from "node:crypto";
import { withTenant } from "@murshid/db";
import { IntegrationHttpError, type GraphClient, type GraphEventBody } from "@murshid/integrations";
import { addDays, isLocale, itsmRef, localDate, newId, OPEN_TASK_STATUSES, pickText, taskRef, type Locale } from "@murshid/shared";
import { config } from "../config";
import { logger } from "../logger";
import { graphClient } from "./clients";
import { parseSettings } from "./settings";

/**
 * Outlook calendar sync over Microsoft Graph (PLAN 6.3). Murshid writes, and keeps in step:
 *   - an all-day event on each open task's due date, in its owner's calendar;
 *   - a timed event for each planned CAB meeting, in the calendar of every member of the board.
 * Events are marked "free" with a reminder the morning before. When a task is done, reassigned
 * or has no due date, or a meeting is cancelled, Murshid deletes its event. Each event's body is
 * hashed, so an unchanged event costs no call. ICS attachments in emails keep working without
 * this connection (ARCHITECTURE §15).
 */

export interface CalendarSyncResult {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
  failed: number;
}

interface Desired {
  sourceType: "task" | "cab_meeting";
  sourceId: string;
  mailbox: string;
  event: GraphEventBody;
  hash: string;
}

const MAX_CALLS_PER_RUN = 300;

function keyOf(d: { sourceType: string; sourceId: string; mailbox: string }): string {
  return `${d.sourceType}:${d.sourceId}:${d.mailbox}`;
}

function hashEvent(event: GraphEventBody): string {
  const { transactionId: _t, ...rest } = event;
  return createHash("sha256").update(JSON.stringify(rest)).digest("hex");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function body(lines: string[], link: string, locale: Locale): GraphEventBody["body"] {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const open = locale === "ar" ? "فتح في كيوبترا" : "Open in QuPetra";
  return {
    contentType: "HTML",
    content: `<div dir="${dir}">${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}<p><a href="${escapeHtml(link)}">${open}</a></p></div>`,
  };
}

function inDomains(email: string, domains: string[]): boolean {
  if (!domains.length) return true;
  const host = email.toLowerCase().split("@")[1] ?? "";
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Syncs a tenant's Outlook events. Null when the tenant has no enabled Graph connection. */
export async function syncCalendars(tenantId: string, now: Date = new Date()): Promise<CalendarSyncResult | null> {
  const ctx = { tenantId, actorType: "system" as const };
  const appUrl = config().APP_URL;
  const loaded = await withTenant(ctx, async (tx) => {
    const conn = await tx.integrationConnection.findFirst({ where: { tenantId, kind: "microsoft_graph", enabled: true } });
    if (!conn?.secret) return null;
    const settings = parseSettings("microsoft_graph", conn.settings);
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const timeZone = ((tenant.settings as { timeZone?: string } | null)?.timeZone as string | undefined) ?? "Asia/Riyadh";
    const today = localDate(now, timeZone);
    const desired: Desired[] = [];

    const people = new Map<string, { email: string; locale: Locale }>();
    const person = async (ids: string[]) => {
      const missing = ids.filter((id) => !people.has(id));
      if (!missing.length) return;
      const rows = await tx.tenantMembership.findMany({
        where: { id: { in: missing }, status: "active" },
        select: { id: true, user: { select: { email: true, locale: true } } },
      });
      for (const r of rows) people.set(r.id, { email: r.user.email.toLowerCase(), locale: isLocale(r.user.locale) ? r.user.locale : "ar" });
    };

    if (settings.syncTasks) {
      const tasks = await tx.task.findMany({
        where: { status: { in: [...OPEN_TASK_STATUSES] }, ownerId: { not: null }, dueDate: { gte: new Date(`${addDays(today, -30)}T00:00:00Z`) } },
        select: { id: true, number: true, title: true, ownerId: true, dueDate: true },
        orderBy: { dueDate: "asc" },
        take: 5000,
      });
      await person(tasks.map((t) => t.ownerId!));
      for (const t of tasks) {
        const p = people.get(t.ownerId!);
        if (!p || !t.dueDate || !inDomains(p.email, settings.mailboxDomains)) continue;
        const due = t.dueDate.toISOString().slice(0, 10);
        const ref = taskRef(t.number);
        const title = pickText(t.title, p.locale);
        const event: GraphEventBody = {
          subject: `${ref} · ${title}`.slice(0, 255),
          body: body([p.locale === "ar" ? `موعد تسليم المهمة ${ref}` : `Task ${ref} is due`, title], `${appUrl}/tasks/${t.id}`, p.locale),
          start: { dateTime: `${due}T00:00:00`, timeZone },
          end: { dateTime: `${addDays(due, 1)}T00:00:00`, timeZone },
          isAllDay: true,
          showAs: "free",
          isReminderOn: true,
          // All-day events start at midnight: 15 hours before is 09:00 the day before.
          reminderMinutesBeforeStart: 900,
          categories: ["QuPetra"],
        };
        desired.push({ sourceType: "task", sourceId: t.id, mailbox: p.email, event, hash: hashEvent(event) });
      }
    }

    if (settings.syncCab) {
      const meetings = await tx.cabMeeting.findMany({
        where: { status: "planned", scheduledAt: { gte: new Date(now.getTime() - 24 * 3600_000) } },
        select: { id: true, number: true, groupId: true, emergency: true, scheduledAt: true, durationMinutes: true, location: true },
        take: 200,
      });
      const members = await tx.groupMember.findMany({ where: { groupId: { in: [...new Set(meetings.map((m) => m.groupId))] } } });
      await person(members.map((m) => m.membershipId));
      for (const m of meetings) {
        const ref = itsmRef("cab", m.number);
        for (const member of members.filter((x) => x.groupId === m.groupId)) {
          const p = people.get(member.membershipId);
          if (!p || !inDomains(p.email, settings.mailboxDomains)) continue;
          const end = new Date(m.scheduledAt.getTime() + m.durationMinutes * 60_000);
          const name = m.emergency
            ? p.locale === "ar" ? "اجتماع المجلس الاستشاري للتغيير الطارئ" : "Emergency CAB meeting"
            : p.locale === "ar" ? "اجتماع المجلس الاستشاري للتغيير" : "CAB meeting";
          const event: GraphEventBody = {
            subject: `${ref} · ${name}`,
            body: body([name, ref], `${appUrl}/itsm/cab/${m.id}`, p.locale),
            start: { dateTime: m.scheduledAt.toISOString().slice(0, 19), timeZone: "UTC" },
            end: { dateTime: end.toISOString().slice(0, 19), timeZone: "UTC" },
            isAllDay: false,
            showAs: "busy",
            isReminderOn: true,
            reminderMinutesBeforeStart: 30,
            categories: ["QuPetra"],
            ...(m.location ? { location: { displayName: m.location } } : {}),
          };
          desired.push({ sourceType: "cab_meeting", sourceId: m.id, mailbox: p.email, event, hash: hashEvent(event) });
        }
      }
    }

    const links = await tx.calendarEventLink.findMany({ where: { connectionId: conn.id } });
    return { conn, settings, desired, links };
  });
  if (!loaded) return null;

  const { conn, settings, desired, links } = loaded;
  const result: CalendarSyncResult = { created: 0, updated: 0, deleted: 0, unchanged: 0, failed: 0 };
  let client: GraphClient;
  try {
    client = graphClient(conn, settings);
  } catch (error) {
    logger().warn({ tenantId, err: String(error) }, "calendar sync: connection not usable");
    return { ...result, failed: desired.length };
  }
  const byKey = new Map(links.map((l) => [keyOf(l), l]));
  const wanted = new Set(desired.map(keyOf));
  let calls = 0;
  const save = (fn: Parameters<typeof withTenant>[1]) => withTenant(ctx, fn);

  for (const d of desired) {
    const link = byKey.get(keyOf(d));
    if (link && link.hash === d.hash) {
      result.unchanged++;
      continue;
    }
    if (calls >= MAX_CALLS_PER_RUN) break;
    calls++;
    try {
      if (link) {
        try {
          await client.updateEvent(d.mailbox, link.eventId, d.event);
          await save((tx) => tx.calendarEventLink.update({ where: { id: link.id }, data: { hash: d.hash, syncedAt: new Date() } }));
          result.updated++;
          continue;
        } catch (error) {
          // Deleted in Outlook: create it again below.
          if (!(error instanceof IntegrationHttpError && error.code === "not_found")) throw error;
        }
      }
      const linkId = link?.id ?? newId();
      const eventId = await client.createEvent(d.mailbox, { ...d.event, transactionId: linkId });
      await save((tx) =>
        link
          ? tx.calendarEventLink.update({ where: { id: link.id }, data: { eventId, hash: d.hash, syncedAt: new Date() } })
          : tx.calendarEventLink.create({
              data: { id: linkId, tenantId, connectionId: conn.id, sourceType: d.sourceType, sourceId: d.sourceId, mailbox: d.mailbox, eventId, hash: d.hash },
            }),
      );
      result.created++;
    } catch (error) {
      result.failed++;
      logger().warn({ tenantId, source: keyOf(d), err: error instanceof Error ? error.message : String(error) }, "calendar event sync failed");
    }
  }

  for (const link of links) {
    if (wanted.has(keyOf(link))) continue;
    if (calls >= MAX_CALLS_PER_RUN) break;
    calls++;
    try {
      await client.deleteEvent(link.mailbox, link.eventId);
      await save((tx) => tx.calendarEventLink.delete({ where: { id: link.id } }));
      result.deleted++;
    } catch (error) {
      result.failed++;
      logger().warn({ tenantId, source: keyOf(link), err: error instanceof Error ? error.message : String(error) }, "calendar event delete failed");
    }
  }
  return result;
}
