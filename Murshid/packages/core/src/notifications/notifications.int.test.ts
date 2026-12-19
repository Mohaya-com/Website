import { db, disconnectAll } from "@murshid/db";
import { createMemoryMailer, type Mailer, type MailMessage } from "@murshid/integrations";
import { localParts } from "@murshid/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setChannelsForTesting } from "../channels";
import { withContext } from "../context";
import { createTask, setAssignee } from "../tasks";
import { testActor, type TestActor } from "../testing";
import {
  afterQuietHours,
  closeLive,
  deliverDirectEmail,
  getNotificationSettings,
  listNotifications,
  markRead,
  notify,
  scheduleDeliveries,
  sendDueDeliveries,
  unreadCount,
  updateNotificationSettings,
} from "./index";

let pmo: TestActor;
let lama: TestActor;
let omar: TestActor;
let tenantId: string;
let mail: Mailer & { sent: MailMessage[] };
const teams: Array<{ to: string; title: string; link: string }> = [];

const o = () => db("owner");
const t = (en: string, ar = en) => ({ ar, en });

/** Runs what the worker does for new notifications: plan and send their deliveries. */
async function deliverNew(): Promise<void> {
  const events = await o().outboxEvent.findMany({ where: { tenantId, type: "notifications.created", processedAt: null } });
  for (const e of events) {
    await scheduleDeliveries(tenantId, (e.payload as { ids: string[] }).ids);
    await o().outboxEvent.update({ where: { id: e.id }, data: { processedAt: new Date() } });
  }
}

async function assignTo(person: TestActor, title = "Update the incident runbook") {
  const taskId = await createTask(pmo.ctx, { title: t(title, "تحديث دليل الحوادث"), dueDate: "2027-03-04" });
  await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskId, "owner", person.membershipId));
  await deliverNew();
  return taskId;
}

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "Reem PMO" });
  tenantId = pmo.ctx.tenantId;
  lama = await testActor({ tenantId, roles: ["task_executor"], name: "Lama" });
  omar = await testActor({ tenantId, roles: ["task_executor"], name: "Omar" });
  await o().user.update({ where: { id: omar.userId }, data: { locale: "en" } });
});

beforeEach(() => {
  mail = createMemoryMailer();
  teams.length = 0;
  setChannelsForTesting({
    mailer: mail,
    teams: { mode: "stub", send: async (to, m) => (teams.push({ to, title: m.title, link: m.link }), { id: String(teams.length) }) },
  });
});

afterAll(async () => {
  setChannelsForTesting({ mailer: undefined, teams: undefined });
  await closeLive();
  await disconnectAll();
});

describe("in-app notifications", () => {
  it("lists, counts and marks a person's own notifications", async () => {
    const taskId = await assignTo(lama);
    const { items, unread } = await listNotifications(lama.ctx, "ar");
    expect(unread).toBe(1);
    expect(items[0]).toMatchObject({ type: "task.assigned", link: `/tasks/${taskId}`, read: false });
    expect(items[0]!.title).toContain("T-0001");
    // Nobody else sees it, and marking is limited to one's own.
    expect((await listNotifications(omar.ctx, "en")).items).toEqual([]);
    expect(await markRead(omar.ctx)).toBe(0);
    expect(await markRead(lama.ctx, [items[0]!.id])).toBe(1);
    expect(await unreadCount(lama.ctx)).toBe(0);
  });

  it("notifies each person once per dedupe key", async () => {
    const send = () =>
      withContext(pmo.ctx, (tx) =>
        notify(tx, tenantId, { type: "task.unblocked", recipientIds: [lama.membershipId, lama.membershipId], dedupeKey: "same", payload: { link: "/tasks/x" } }),
      );
    expect(await send()).toBe(1);
    expect(await send()).toBe(0);
  });
});

describe("email and Teams", () => {
  it("emails an assignment in the person's language, with a calendar entry", async () => {
    await assignTo(omar, "Review the patch report");
    expect(mail.sent).toHaveLength(1);
    const [message] = mail.sent;
    expect(message!.to).toMatch(/@/);
    expect(message!.subject).toContain("T-0002");
    expect(message!.html).toContain('dir="ltr"');
    expect(message!.html).toContain("Review the patch report");
    expect(message!.attachments?.[0]).toMatchObject({ filename: "T-0002.ics" });
    expect(message!.attachments?.[0]!.content).toContain("DTSTART;VALUE=DATE:20270304");
    const delivery = await o().notificationDelivery.findFirst({ where: { membershipId: omar.membershipId } });
    expect(delivery).toMatchObject({ channel: "email", status: "sent", attempts: 1, subject: message!.subject });

    // Arabic by default, right to left.
    await assignTo(lama, "Second task");
    expect(mail.sent.at(-1)!.html).toContain('dir="rtl"');
  });

  it("sends escalations to Teams as well (stub)", async () => {
    await withContext(pmo.ctx, (tx) =>
      notify(tx, tenantId, {
        type: "task.escalated",
        recipientIds: [omar.membershipId],
        payload: { link: "/tasks/abc", taskNumber: 9, taskTitle: t("Late task"), daysOverdue: 3 },
      }),
    );
    await deliverNew();
    expect(teams).toEqual([expect.objectContaining({ link: expect.stringMatching(/\/tasks\/abc$/) })]);
    expect(mail.sent).toHaveLength(1);
  });

  it("follows each person's channel choices", async () => {
    await updateNotificationSettings(omar.ctx, { channels: { "task.assigned": [] }, quietStart: null, quietEnd: null, weeklyDigest: false });
    const settings = await getNotificationSettings(omar.ctx);
    expect(settings.channels["task.assigned"]).toEqual([]);
    expect(settings.channels["task.reminder"]).toEqual(["email"]);
    expect(settings.weeklyDigest).toBe(false);
    await assignTo(omar, "Third task");
    expect(mail.sent).toEqual([]);
    // Still in the app.
    expect((await listNotifications(omar.ctx, "en")).items.some((i) => i.title.includes("T-0004"))).toBe(true);
  });

  it("holds email during quiet hours", async () => {
    const tz = "Asia/Riyadh";
    const p = localParts(new Date(), tz);
    const minute = p.hour * 60 + p.minute;
    // A quiet window that started a minute ago and ends in two hours.
    const quietStart = (minute + 1439) % 1440;
    const quietEnd = (minute + 120) % 1440;
    await updateNotificationSettings(lama.ctx, { channels: {}, quietStart, quietEnd, weeklyDigest: true });
    await assignTo(lama, "Quiet task");
    expect(mail.sent).toEqual([]);
    const held = await o().notificationDelivery.findFirst({ where: { membershipId: lama.membershipId, status: "pending" } });
    expect(held!.notBefore.getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);
    expect(afterQuietHours(new Date(), quietStart, quietEnd, tz).getTime()).toBe(held!.notBefore.getTime() - (held!.notBefore.getTime() % 60_000));
    await updateNotificationSettings(lama.ctx, { channels: {}, quietStart: null, quietEnd: null, weeklyDigest: true });
    await o().notificationDelivery.update({ where: { id: held!.id }, data: { notBefore: new Date() } });
  });

  it("retries a failing send with backoff, then gives up", async () => {
    let calls = 0;
    setChannelsForTesting({
      mailer: {
        async send() {
          calls += 1;
          throw new Error("SMTP connection refused");
        },
        async verify() {},
      },
    });
    const result = await sendDueDeliveries(tenantId);
    expect(result).toMatchObject({ sent: 0, failed: 1 });
    const retry = await o().notificationDelivery.findFirst({ where: { membershipId: lama.membershipId, status: "pending" } });
    expect(retry).toMatchObject({ attempts: 1, lastError: "SMTP connection refused" });
    expect(retry!.notBefore.getTime()).toBeGreaterThan(Date.now());
    // Not due yet: nothing is tried.
    expect(await sendDueDeliveries(tenantId)).toMatchObject({ sent: 0, failed: 0 });
    await o().notificationDelivery.update({ where: { id: retry!.id }, data: { attempts: 4, notBefore: new Date() } });
    await sendDueDeliveries(tenantId);
    expect(await o().notificationDelivery.findUnique({ where: { id: retry!.id } })).toMatchObject({ status: "failed", attempts: 5 });
    expect(calls).toBe(2);
  });

  it("records email as skipped when SMTP is not configured", async () => {
    setChannelsForTesting({ mailer: null });
    await assignTo(lama, "No SMTP task");
    const skipped = await o().notificationDelivery.findFirst({ where: { membershipId: lama.membershipId, status: "skipped" } });
    expect(skipped).toMatchObject({ lastError: "SMTP is not configured" });
  });

  it("sends a direct email (the digest) at most once per key", async () => {
    const render = () => ({ subject: "Weekly digest", html: "<p>hi</p>", text: "hi" });
    const input = { membershipId: lama.membershipId, kind: "digest.weekly", idempotencyKey: "digest:2026-12-13", render };
    expect(await deliverDirectEmail(tenantId, input)).toBe("sent");
    expect(await deliverDirectEmail(tenantId, input)).toBe("already_sent");
    expect(mail.sent.map((m) => m.subject)).toEqual(["Weekly digest"]);
  });
});
