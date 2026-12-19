import { db, disconnectAll } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withContext } from "../context";
import { ForbiddenError } from "../errors";
import { createTask, getTask, setAssignee, transitionTask, updateTask } from "../tasks";
import { testActor, type TestActor } from "../testing";
import { acknowledgeEscalation, saveEscalationRule, saveReminderPolicy, sweepEscalations, sweepReminders } from "./index";

// Demo Bank's calendar: Asia/Riyadh (UTC+3), Sunday–Thursday, notifications at 08:00.
let pmo: TestActor;
let admin: TestActor;
let executor: TestActor;
let teammate: TestActor;
let reviewer: TestActor;
let manager: TestActor;
let outsider: TestActor;
let tenantId: string;

const o = () => db("owner");
const t = (en: string) => ({ ar: en, en });
const riyadh = (date: string, hour: number, minute = 0) =>
  new Date(`${date}T${String(hour - 3).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`);

async function notes(membershipId: string, type: string) {
  return o().notification.findMany({ where: { membershipId, type }, orderBy: { createdAt: "asc" } });
}

async function pending(taskId: string) {
  return o().reminder.findMany({ where: { taskId, sentAt: null }, orderBy: { scheduledFor: "asc" } });
}

async function assign(taskId: string, owner: TestActor, rev?: TestActor) {
  await withContext(pmo.ctx, async (tx) => {
    await setAssignee(tx, pmo.ctx, taskId, "owner", owner.membershipId);
    if (rev) await setAssignee(tx, pmo.ctx, taskId, "reviewer", rev.membershipId);
  });
}

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "PMO Lead" });
  tenantId = pmo.ctx.tenantId;
  admin = await testActor({ tenantId, roles: ["tenant_admin"], name: "Tenant Admin" });
  executor = await testActor({ tenantId, roles: ["task_executor"], name: "Executor" });
  teammate = await testActor({ tenantId, roles: ["task_executor"], name: "Teammate" });
  reviewer = await testActor({ tenantId, roles: ["reviewer"], name: "Reviewer" });
  manager = await testActor({ tenantId, roles: [], name: "Line Manager" });
  outsider = await testActor({ tenantId, roles: ["task_executor"], name: "Outsider" });
  await o().tenantMembership.update({ where: { id: executor.membershipId }, data: { managerId: manager.membershipId } });
});

afterAll(() => disconnectAll());

describe("reminders", () => {
  let taskId: string;

  it("plans reminders 7, 3 and 1 days before and on the due date, at the notify hour", async () => {
    taskId = await createTask(pmo.ctx, { title: t("Quarterly access review"), dueDate: "2027-03-04" });
    expect(await pending(taskId)).toEqual([]); // no owner yet
    await assign(taskId, executor);
    expect((await pending(taskId)).map((r) => [r.offsetDays, r.scheduledFor.toISOString()])).toEqual([
      [7, riyadh("2027-02-25", 8).toISOString()],
      [3, riyadh("2027-03-01", 8).toISOString()],
      [1, riyadh("2027-03-03", 8).toISOString()],
      [0, riyadh("2027-03-04", 8).toISOString()],
    ]);
  });

  it("re-plans when the due date moves to a weekend: a reminder on Friday or Saturday moves to Thursday", async () => {
    // Sunday 7 March: one day before is Saturday, so that reminder moves to Thursday 4 March,
    // where it replaces the three-days-before reminder.
    await updateTask(pmo.ctx, taskId, { dueDate: "2027-03-07" });
    expect((await pending(taskId)).map((r) => [r.offsetDays, r.scheduledFor.toISOString().slice(0, 10)])).toEqual([
      [7, "2027-02-28"],
      [1, "2027-03-04"],
      [0, "2027-03-07"],
    ]);
  });

  it("sends each reminder once, to the current owner only", async () => {
    expect(await sweepReminders(tenantId, riyadh("2027-02-28", 7, 59))).toBe(0);
    expect(await sweepReminders(tenantId, riyadh("2027-02-28", 8, 1))).toBe(1);
    expect(await sweepReminders(tenantId, riyadh("2027-02-28", 8, 2))).toBe(0);
    const [first] = await notes(executor.membershipId, "task.reminder");
    expect(first!.payload).toMatchObject({ daysLeft: 7, dueDate: "2027-03-07", link: `/tasks/${taskId}` });

    // Handing the task over re-plans the unsent reminders for the new owner. (The plan starts
    // from the real clock, so the new owner's seven-day reminder is still ahead of it.)
    await assign(taskId, teammate);
    expect(new Set((await pending(taskId)).map((r) => r.membershipId))).toEqual(new Set([teammate.membershipId]));
    expect(await sweepReminders(tenantId, riyadh("2027-03-07", 9))).toBe(3);
    const left = (await notes(teammate.membershipId, "task.reminder")).map((n) => (n.payload as { daysLeft: number }).daysLeft);
    expect(left.sort((a, b) => b - a)).toEqual([7, 1, 0]);
    expect(await notes(executor.membershipId, "task.reminder")).toHaveLength(1);
  });

  it("uses the tenant's reminder policy per priority", async () => {
    await expect(saveReminderPolicy(pmo.ctx, { priority: "critical", offsetDays: [14, 2] })).rejects.toBeInstanceOf(ForbiddenError);
    await saveReminderPolicy(admin.ctx, { priority: "critical", offsetDays: [14, 2] });
    const critical = await createTask(pmo.ctx, { title: t("Patch the core banking servers"), priority: "critical", dueDate: "2027-04-29" });
    await assign(critical, executor);
    expect((await pending(critical)).map((r) => r.offsetDays)).toEqual([14, 2]);
  });

  it("drops unsent reminders when the task closes", async () => {
    const closing = await createTask(pmo.ctx, { title: t("Retire the old VPN"), dueDate: "2027-05-20" });
    await assign(closing, executor);
    expect((await pending(closing)).length).toBeGreaterThan(0);
    await transitionTask(pmo.ctx, closing, { to: "cancelled", reason: "Replaced by the new remote access project" });
    expect(await pending(closing)).toEqual([]);
  });
});

describe("escalations", () => {
  let taskId: string;

  it("fires each step once, on working days, after the notify hour", async () => {
    // Due Tuesday 1 December 2026.
    taskId = await createTask(pmo.ctx, { title: t("Fix the backup failure"), dueDate: "2026-12-01" });
    await assign(taskId, executor, reviewer);

    expect(await sweepEscalations(tenantId, riyadh("2026-12-01", 20))).toBe(0); // not overdue yet
    expect(await sweepEscalations(tenantId, riyadh("2026-12-02", 7))).toBe(0); // before 08:00
    expect(await sweepEscalations(tenantId, riyadh("2026-12-02", 9))).toBe(1); // +1: owner and reviewer
    expect(await sweepEscalations(tenantId, riyadh("2026-12-02", 10))).toBe(0); // already fired
    expect(await sweepEscalations(tenantId, riyadh("2026-12-04", 9))).toBe(0); // Friday
    expect(await sweepEscalations(tenantId, riyadh("2026-12-06", 9))).toBe(1); // Sunday, +5: manager (step +3, caught up)
    expect(await sweepEscalations(tenantId, riyadh("2026-12-08", 7))).toBe(0); // +7 but before 08:00
    expect(await sweepEscalations(tenantId, riyadh("2026-12-08", 9))).toBe(1); // +7: the PMO

    expect((await notes(executor.membershipId, "task.escalated")).map((n) => (n.payload as { daysOverdue: number }).daysOverdue)).toEqual([1]);
    expect((await notes(reviewer.membershipId, "task.escalated"))).toHaveLength(1);
    expect((await notes(manager.membershipId, "task.escalated")).map((n) => (n.payload as { daysOverdue: number }).daysOverdue)).toEqual([3]);
    expect((await notes(pmo.membershipId, "task.escalated")).map((n) => (n.payload as { daysOverdue: number }).daysOverdue)).toEqual([7]);
  });

  it("shows the trail on the task and lets recipients acknowledge", async () => {
    const detail = await getTask(pmo.ctx, taskId);
    expect(detail.escalated).toBe(true);
    expect(detail.escalations.map((e) => [e.stepIndex, e.daysOverdue, e.recipients.map((r) => r.name).sort()])).toEqual([
      [0, 1, ["Executor", "Reviewer"]],
      [1, 3, ["Line Manager"]],
      [2, 7, ["PMO Lead"]],
    ]);
    const managerStep = detail.escalations[1]!;
    await expect(acknowledgeEscalation(outsider.ctx, managerStep.id)).rejects.toBeInstanceOf(ForbiddenError);
    await acknowledgeEscalation(manager.ctx, managerStep.id);
    const after = await getTask(pmo.ctx, taskId);
    expect(after.escalations[1]).toMatchObject({ acknowledgedBy: { name: "Line Manager" }, canAcknowledge: false });
    expect(after.escalations[2]).toMatchObject({ acknowledgedBy: null, canAcknowledge: true });
  });

  it("starts a new cycle when the due date moves, and stops when the task is done", async () => {
    await updateTask(pmo.ctx, taskId, { dueDate: "2026-12-10", reason: "Vendor support ticket opened" });
    // Monday 14 December: four days past the new date, so the first two steps fire again.
    expect(await sweepEscalations(tenantId, riyadh("2026-12-14", 9))).toBe(2);
    const trail = (await getTask(pmo.ctx, taskId)).escalations;
    expect(trail.filter((e) => e.dueDate === "2026-12-10").map((e) => e.stepIndex)).toEqual([0, 1]);

    await transitionTask(pmo.ctx, taskId, { to: "cancelled", reason: "Superseded by the backup platform replacement" });
    expect(await sweepEscalations(tenantId, riyadh("2026-12-20", 9))).toBe(0);
  });

  it("follows the tenant's escalation rule", async () => {
    await expect(
      saveEscalationRule(admin.ctx, { priority: "high", steps: [{ daysOverdue: 2, recipients: ["manager"] }, { daysOverdue: 1, recipients: ["owner"] }] }),
    ).rejects.toThrow();
    await saveEscalationRule(admin.ctx, { priority: "high", steps: [{ daysOverdue: 2, recipients: ["group_lead", "manager"] }] });
    const urgent = await createTask(pmo.ctx, { title: t("Renew the TLS certificates"), priority: "high", dueDate: "2026-12-13" });
    await assign(urgent, executor);
    expect(await sweepEscalations(tenantId, riyadh("2026-12-14", 9))).toBe(0); // one day late: nothing yet for high
    expect(await sweepEscalations(tenantId, riyadh("2026-12-15", 9))).toBe(1);
    const latest = (await notes(manager.membershipId, "task.escalated")).at(-1)!;
    expect(latest.payload).toMatchObject({ link: `/tasks/${urgent}`, daysOverdue: 2 });
  });
});
