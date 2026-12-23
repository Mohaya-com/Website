import { db, disconnectAll } from "@murshid/db";
import { createMemoryMailer } from "@murshid/integrations";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setChannelsForTesting } from "../channels";
import { withContext } from "../context";
import { ForbiddenError } from "../errors";
import { closeLive } from "../notifications";
import { createTask, setAssignee } from "../tasks";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { digestDue, executiveSummary, myDigest, sendMyDigest, sendWeeklyDigests } from "./index";

let pmo: TestActor;
let executor: TestActor;
let reviewer: TestActor;
let idle: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let mail: ReturnType<typeof createMemoryMailer>;

const o = () => db("owner");
const t = (en: string) => ({ ar: `مهمة ${en}`, en });
// Sunday 10 January 2027, 09:00 in Riyadh: the first working day, after the notification hour.
const SUNDAY_9AM = new Date("2027-01-10T06:00:00Z");

async function task(title: string, dueDate: string, owner: TestActor, reviewerActor?: TestActor) {
  const id = await createTask(pmo.ctx, { title: t(title), controlId: fx.controls["3.3.8"]!, dueDate });
  await withContext(pmo.ctx, async (tx) => {
    await setAssignee(tx, pmo.ctx, id, "owner", owner.membershipId);
    if (reviewerActor) await setAssignee(tx, pmo.ctx, id, "reviewer", reviewerActor.membershipId);
  });
  return id;
}

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "Reem PMO" });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  executor = await testActor({ tenantId, roles: ["task_executor"], name: "Lama Executor" });
  reviewer = await testActor({ tenantId, roles: ["reviewer"], name: "Huda Reviewer" });
  idle = await testActor({ tenantId, roles: ["task_executor"], name: "Omar Idle" });
  await o().user.update({ where: { id: reviewer.userId }, data: { locale: "en" } });

  await task("Overdue procedure", "2027-01-04", executor);
  await task("Patch report", "2027-01-14", executor);
  await task("Later work", "2027-03-01", executor);
  const inReview = await task("KPI review", "2027-01-20", executor, reviewer);
  await o().task.update({ where: { id: inReview }, data: { status: "in_review" } });
  await o().controlStatus.create({
    data: { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3 },
  });
  await o().maturitySnapshot.createMany({
    data: [
      { id: newId(), tenantId, frameworkId: fx.frameworkId, scope: "framework", scopeId: fx.frameworkId, level: 1.5, target: 3, atTarget: 0, source: "assessment", takenAt: new Date("2027-01-01T00:00:00Z") },
      { id: newId(), tenantId, frameworkId: fx.frameworkId, scope: "framework", scopeId: fx.frameworkId, level: 2, target: 3, atTarget: 0.25, source: "evidence", takenAt: new Date("2027-01-08T00:00:00Z") },
    ],
  });
});

beforeEach(() => {
  mail = createMemoryMailer();
  setChannelsForTesting({ mailer: mail });
});

afterAll(async () => {
  setChannelsForTesting({ mailer: undefined });
  await closeLive();
  await disconnectAll();
});

describe("weekly digest", () => {
  it("is due on the first working day from the notification hour", () => {
    const settings = pmo.ctx.settings;
    expect(digestDue(settings, SUNDAY_9AM)).toBe(true);
    expect(digestDue(settings, new Date("2027-01-10T04:00:00Z"))).toBe(false); // 07:00 Riyadh
    expect(digestDue(settings, new Date("2027-01-11T06:00:00Z"))).toBe(false); // Monday
  });

  it("collects a person's overdue, due-soon and review work", async () => {
    const mine = await myDigest(executor.ctx, SUNDAY_9AM);
    expect(mine.today).toBe("2027-01-10");
    expect(mine.overdue.map((x) => [x.title.en, x.daysOverdue])).toEqual([["Overdue procedure", 6]]);
    expect(mine.dueSoon.map((x) => x.title.en)).toEqual(["Patch report"]);
    expect((await myDigest(reviewer.ctx, SUNDAY_9AM)).toReview.map((x) => x.title.en)).toEqual(["KPI review"]);
  });

  it("summarizes the tenant for people who hold report:export", async () => {
    await expect(executiveSummary(executor.ctx, SUNDAY_9AM)).rejects.toBeInstanceOf(ForbiddenError);
    const summary = await executiveSummary(pmo.ctx, SUNDAY_9AM);
    expect(summary.tasks).toMatchObject({ open: 4, overdue: 1 });
    expect(summary.frameworks).toEqual([expect.objectContaining({ code: "SAMA-ITGF", level: 2, target: 3, change: 0.5 })]);
    expect(summary.topOverdue.map((x) => [x.title.en, x.owner])).toEqual([["Overdue procedure", "Lama Executor"]]);
  });

  it("sends once a week, in each reader's language, and skips people with nothing to report", async () => {
    expect(await sendWeeklyDigests(tenantId, new Date("2027-01-11T06:00:00Z"))).toEqual({ sent: 0, skipped: 0, failed: 0 });
    const run = await sendWeeklyDigests(tenantId, SUNDAY_9AM);
    expect(run).toEqual({ sent: 3, skipped: 0, failed: 0 });
    const recipients = await o().notificationDelivery.findMany({ where: { tenantId, kind: "digest.weekly" }, select: { membershipId: true, subject: true } });
    expect(recipients.map((r) => r.membershipId).sort()).toEqual([executor.membershipId, reviewer.membershipId, pmo.membershipId].sort());
    expect(recipients.some((r) => r.membershipId === idle.membershipId)).toBe(false);

    const english = recipients.find((r) => r.membershipId === reviewer.membershipId)!;
    expect(english.subject).toBe("Your weekly QUPETra digest (2027-01-10)");
    const arabicMail = mail.sent.find((m) => m.subject.startsWith("ملخصك الأسبوعي"))!;
    expect(arabicMail.html).toContain('dir="rtl"');
    expect(mail.sent.some((m) => m.text.includes("Executive summary") || m.text.includes("ملخص تنفيذي"))).toBe(true);

    // Later the same day: already sent.
    expect((await sendWeeklyDigests(tenantId, new Date("2027-01-10T10:00:00Z"))).sent).toBe(0);
  });

  it("respects the opt-out and sends a preview on request", async () => {
    await o().notificationSetting.create({ data: { membershipId: executor.membershipId, tenantId, channels: {}, weeklyDigest: false } });
    const run = await sendWeeklyDigests(tenantId, new Date("2027-01-17T06:00:00Z"));
    expect(run.sent).toBe(2);
    expect(await sendMyDigest(executor.ctx, SUNDAY_9AM)).toBe("sent");
    expect(mail.sent.at(-1)!.subject).toContain("ملخصك الأسبوعي");
  });
});
