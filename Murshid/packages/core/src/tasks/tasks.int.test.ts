import { db, disconnectAll } from "@murshid/db";
import { newId, SodViolationError } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withContext } from "../context";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import {
  addComment,
  addDependency,
  claimTask,
  createTask,
  generateTasksFromRoadmap,
  getTask,
  listTasks,
  removeDependency,
  setAssignee,
  transitionTask,
  updateTask,
} from "./index";

let pmo: TestActor;
let executor: TestActor;
let teammate: TestActor;
let reviewer: TestActor;
let controlOwner: TestActor;
let domain34: TestActor;
let outsider: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let roadmapId: string;
let draftRoadmapId: string;
let groupId: string;
/** roadmap item key → task id */
const taskOf: Record<string, string> = {};

const o = () => db("owner");
const t = (en: string) => ({ ar: en, en });

async function notificationsOf(membershipId: string, type?: string) {
  return o().notification.findMany({ where: { membershipId, ...(type ? { type } : {}) }, orderBy: { createdAt: "asc" } });
}

async function roadmap(status: "approved" | "draft"): Promise<{ id: string; items: Record<string, string> }> {
  const goalId = newId();
  await o().goal.create({
    data: { id: goalId, tenantId, frameworkIds: [fx.frameworkId], statement: t("Level 3"), targetLevel: 3, deadline: new Date("2027-12-31") },
  });
  const id = newId();
  await o().roadmap.create({ data: { id, tenantId, goalId, version: 1, status, approvedAt: status === "approved" ? new Date() : null } });
  const phases = [newId(), newId()];
  await o().roadmapPhase.createMany({
    data: [
      { id: phases[0]!, tenantId, roadmapId: id, sortOrder: 1, name: t("Foundations"), startDate: new Date("2027-01-03"), endDate: new Date("2027-04-30"), gateCriteria: [] },
      { id: phases[1]!, tenantId, roadmapId: id, sortOrder: 2, name: t("Implementation"), startDate: new Date("2027-05-01"), endDate: new Date("2027-08-31"), gateCriteria: [] },
    ],
  });
  const milestones = [newId(), newId()];
  await o().milestone.createMany({
    data: [
      { id: milestones[0]!, tenantId, phaseId: phases[0]!, sortOrder: 1, title: t("Policies approved"), dueDate: new Date("2027-03-02"), targetLevels: {} },
      { id: milestones[1]!, tenantId, phaseId: phases[1]!, sortOrder: 1, title: t("Controls operating"), dueDate: new Date("2027-07-01"), targetLevels: {} },
    ],
  });
  const items = { policy: newId(), patch: newId() };
  await o().roadmapItem.createMany({
    data: [
      {
        id: items.policy, tenantId, milestoneId: milestones[0]!, sortOrder: 1, title: t("Document incident and problem procedures"),
        controlIds: [fx.controls["3.3.8"]!, fx.controls["3.3.9"]!], targetLevel: 3, effortDays: 10, dependsOnIds: [],
        requiredEvidence: [t("Approved procedure"), t("RACI matrix")], frameworkCodes: ["SAMA-ITGF"], sourceChunkIds: [],
      },
      {
        id: items.patch, tenantId, milestoneId: milestones[1]!, sortOrder: 1, title: t("Operate patch management"),
        controlIds: [fx.controls["3.4.9"]!], targetLevel: 3, effortDays: 15, dependsOnIds: [items.policy],
        requiredEvidence: [t("Patch reports")], frameworkCodes: ["SAMA-ITGF"], sourceChunkIds: [],
      },
    ],
  });
  return { id, items };
}

async function approvedEvidence(taskId: string, requiredKey: string, status: "approved" | "submitted" = "approved") {
  const id = newId();
  const number = Math.floor(Math.random() * 1_000_000) + 1;
  await o().evidence.create({
    data: { id, tenantId, number, title: `Evidence ${requiredKey}`, kind: "link", externalUrl: "https://intranet.example/doc", status, createdById: pmo.membershipId },
  });
  await o().evidenceTask.create({ data: { id: newId(), tenantId, evidenceId: id, taskId, requiredKey } });
}

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "Reem PMO" });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  executor = await testActor({ tenantId, roles: ["task_executor"], name: "Lama Executor" });
  teammate = await testActor({ tenantId, roles: ["task_executor"], name: "Omar Teammate" });
  reviewer = await testActor({ tenantId, roles: ["reviewer"], name: "Huda Reviewer" });
  controlOwner = await testActor({ tenantId, roles: ["control_owner"], name: "Sami Control Owner" });
  domain34 = await testActor({ tenantId, roles: [{ role: "domain_owner", scopeType: "domain", scopeId: fx.domains["3.4"]! }], name: "Dana Domain 3.4" });
  outsider = await testActor({ tenantId, roles: [], name: "Nora Outsider" });

  await o().controlStatus.create({
    data: { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3, ownerId: controlOwner.membershipId },
  });
  groupId = newId();
  await o().group.create({ data: { id: groupId, tenantId, code: "TEAM-OPS", name: t("IT Operations") } });
  await o().groupMember.create({ data: { tenantId, groupId, membershipId: teammate.membershipId } });

  const approved = await roadmap("approved");
  roadmapId = approved.id;
  draftRoadmapId = (await roadmap("draft")).id;
  Object.assign(taskOf, approved.items);
});

afterAll(() => disconnectAll());

describe("generating tasks from a roadmap", () => {
  it("creates one task per item and control, with evidence, dependencies and RACI", async () => {
    await expect(generateTasksFromRoadmap(executor.ctx, roadmapId)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(generateTasksFromRoadmap(pmo.ctx, draftRoadmapId)).rejects.toMatchObject({ details: { code: "roadmap_not_approved" } });

    const result = await generateTasksFromRoadmap(pmo.ctx, roadmapId);
    expect(result).toMatchObject({ created: 3, skipped: 0 });
    expect((await o().roadmap.findUnique({ where: { id: roadmapId } }))!.status).toBe("active");

    const tasks = await listTasks(pmo.ctx, { roadmapId });
    expect(tasks.map((x) => [x.ref, x.control?.code, x.status, x.priority, x.dueDate])).toEqual([
      ["T-0001", "3.3.8", "todo", "high", "2027-03-02"],
      ["T-0002", "3.3.9", "todo", "high", "2027-03-02"],
      ["T-0003", "3.4.9", "todo", "medium", "2027-07-01"],
    ]);
    const [incident, problem, patch] = tasks;
    taskOf.incident = incident!.id;
    taskOf.problem = problem!.id;
    taskOf.patch = patch!.id;
    // The patch task waits for both procedure tasks.
    expect(patch!.dependsOnIds.sort()).toEqual([incident!.id, problem!.id].sort());
    expect(patch!.openPrerequisites).toBe(2);
    expect(incident!.evidence).toEqual({ required: 2, approved: 0 });

    const detail = await getTask(pmo.ctx, incident!.id);
    expect(detail.requiredEvidence.map((r) => [r.key, r.title.en, r.criterionIds.length])).toEqual([
      ["e1", "Approved procedure", 1],
      ["e2", "RACI matrix", 1],
    ]);
    expect(detail.requiredEvidence.flatMap((r) => r.criterionIds).sort()).toEqual(Object.values(fx.criteria).sort());
    expect(detail.estimateHours).toBe(40);
    // Accountable: the control owner; Informed: the PMO.
    expect(detail.raci.map((r) => [r.role, r.name])).toEqual([
      ["A", "Sami Control Owner"],
      ["I", "Reem PMO"],
    ]);
  });

  it("adds only missing tasks when run again", async () => {
    expect(await generateTasksFromRoadmap(pmo.ctx, roadmapId)).toMatchObject({ created: 0, skipped: 3 });
  });
});

describe("visibility", () => {
  it("shows a scoped domain owner only their domain's tasks", async () => {
    const seen = await listTasks(domain34.ctx);
    expect(seen.map((x) => x.control?.code)).toEqual(["3.4.9"]);
    await expect(getTask(domain34.ctx, taskOf.incident!)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("hides tasks from people with no role until they are involved", async () => {
    expect(await listTasks(outsider.ctx)).toEqual([]);
    await expect(getTask(outsider.ctx, taskOf.problem!)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("assignment", () => {
  it("assigns an owner and reviewer, refusing the same person for both", async () => {
    await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.incident!, "owner", executor.membershipId));
    await expect(
      withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.incident!, "reviewer", executor.membershipId)),
    ).rejects.toBeInstanceOf(SodViolationError);
    await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.incident!, "reviewer", reviewer.membershipId));

    const [assigned] = await notificationsOf(executor.membershipId, "task.assigned");
    expect(assigned!.payload).toMatchObject({ link: `/tasks/${taskOf.incident}`, taskNumber: 1, dueDate: "2027-03-02", actorName: "Reem PMO" });
    expect(await notificationsOf(reviewer.membershipId, "task.review_assigned")).toHaveLength(1);

    const detail = await getTask(executor.ctx, taskOf.incident!);
    expect(detail.owner?.name).toBe("Lama Executor");
    expect(detail.raci.map((r) => [r.role, r.name])).toEqual([
      ["R", "Lama Executor"],
      ["A", "Sami Control Owner"],
      ["I", "Reem PMO"],
    ]);
    // Reminders are planned once the task has an owner and a due date: 7, 3, 1 days before and on the day.
    expect(detail.reminders.map((r) => r.offsetDays)).toEqual([7, 3, 1, 0]);
  });
});

describe("the task state machine", () => {
  it("lets the owner start and hand in, and holds dependent tasks back", async () => {
    await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.patch!, "owner", executor.membershipId));
    await expect(transitionTask(executor.ctx, taskOf.patch!, { to: "in_progress" })).rejects.toMatchObject({
      details: { code: "dependencies_open", tasks: ["T-0001", "T-0002"] },
    });
    // Someone else's task: visible to a fellow executor, but not theirs to work.
    await expect(transitionTask(teammate.ctx, taskOf.incident!, { to: "in_progress" })).rejects.toBeInstanceOf(ForbiddenError);

    expect(await transitionTask(executor.ctx, taskOf.incident!, { to: "in_progress" })).toBe("in_progress");
    expect(await transitionTask(executor.ctx, taskOf.incident!, { to: "in_review" })).toBe("in_review");
    const statusNote = await notificationsOf(reviewer.membershipId, "task.status_changed");
    expect(statusNote.at(-1)!.payload).toMatchObject({ status: "in_review", actorName: "Lama Executor" });
  });

  it("needs a reason to block, and keeps it", async () => {
    await expect(transitionTask(pmo.ctx, taskOf.problem!, { to: "blocked" })).rejects.toBeInstanceOf(ValidationError);
    await expect(transitionTask(pmo.ctx, taskOf.problem!, { to: "blocked", reason: "short" })).rejects.toBeInstanceOf(ValidationError);
    await transitionTask(pmo.ctx, taskOf.problem!, { to: "blocked", reason: "Waiting for the vendor's procedure template" });
    expect((await getTask(pmo.ctx, taskOf.problem!)).blockedReason).toBe("Waiting for the vendor's procedure template");
    await transitionTask(pmo.ctx, taskOf.problem!, { to: "todo" });
    expect((await getTask(pmo.ctx, taskOf.problem!)).blockedReason).toBeNull();
  });

  it("closes a task only when its evidence is approved, and never by its owner", async () => {
    // The executor cannot close their own task.
    await expect(transitionTask(executor.ctx, taskOf.incident!, { to: "done" })).rejects.toBeInstanceOf(ForbiddenError);

    let detail = await getTask(reviewer.ctx, taskOf.incident!);
    expect(detail.moves.find((m) => m.to === "done")).toEqual({ to: "done", needsReason: false, blockers: ["evidence"] });
    await expect(transitionTask(reviewer.ctx, taskOf.incident!, { to: "done" })).rejects.toMatchObject({
      details: { code: "evidence_missing", keys: ["e1", "e2"] },
    });

    await approvedEvidence(taskOf.incident!, "e1");
    await approvedEvidence(taskOf.incident!, "e2", "submitted");
    await expect(transitionTask(reviewer.ctx, taskOf.incident!, { to: "done" })).rejects.toMatchObject({
      details: { code: "evidence_missing", keys: ["e2"] },
    });
    await approvedEvidence(taskOf.incident!, "e2");
    detail = await getTask(reviewer.ctx, taskOf.incident!);
    expect(detail.evidence).toEqual({ required: 2, approved: 2 });
    expect(await transitionTask(reviewer.ctx, taskOf.incident!, { to: "done" })).toBe("done");
    detail = await getTask(pmo.ctx, taskOf.incident!);
    expect(detail.completedAt).toBeInstanceOf(Date);
    // A closed task has no reminders left.
    expect(detail.reminders.filter((r) => !r.sentAt)).toEqual([]);
  });

  it("refuses a manager closing a task they own", async () => {
    await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.problem!, "owner", pmo.membershipId));
    await transitionTask(pmo.ctx, taskOf.problem!, { to: "in_progress" });
    await transitionTask(pmo.ctx, taskOf.problem!, { to: "in_review" });
    await approvedEvidence(taskOf.problem!, "e1");
    await approvedEvidence(taskOf.problem!, "e2");
    const detail = await getTask(pmo.ctx, taskOf.problem!);
    expect(detail.moves.find((m) => m.to === "done")?.blockers).toEqual(["segregation"]);
    await expect(transitionTask(pmo.ctx, taskOf.problem!, { to: "done" })).rejects.toBeInstanceOf(SodViolationError);
  });

  it("tells the dependent task's owner when the last prerequisite closes", async () => {
    expect(await notificationsOf(executor.membershipId, "task.unblocked")).toHaveLength(0);
    await withContext(pmo.ctx, (tx) => setAssignee(tx, pmo.ctx, taskOf.problem!, "reviewer", reviewer.membershipId));
    await transitionTask(reviewer.ctx, taskOf.problem!, { to: "done" });
    const [unblocked] = await notificationsOf(executor.membershipId, "task.unblocked");
    expect(unblocked!.payload).toMatchObject({ link: `/tasks/${taskOf.patch}`, taskNumber: 3 });
    expect(await transitionTask(executor.ctx, taskOf.patch!, { to: "in_progress" })).toBe("in_progress");
  });

  it("rejects moves the state machine does not allow", async () => {
    await expect(transitionTask(pmo.ctx, taskOf.incident!, { to: "in_review" })).rejects.toMatchObject({
      details: { code: "invalid_transition" },
    });
    // Reopening needs a reason, and clears the completion time.
    await transitionTask(pmo.ctx, taskOf.incident!, { to: "in_progress", reason: "The procedure missed the escalation matrix" });
    expect((await getTask(pmo.ctx, taskOf.incident!)).completedAt).toBeNull();
  });
});

describe("dependencies", () => {
  it("rejects cycles and self-dependencies, and allows removing an edge", async () => {
    await expect(addDependency(pmo.ctx, taskOf.incident!, taskOf.patch!)).rejects.toMatchObject({ details: { code: "dependency_cycle" } });
    await expect(addDependency(pmo.ctx, taskOf.incident!, taskOf.incident!)).rejects.toMatchObject({ details: { code: "dependency_cycle" } });
    await expect(addDependency(executor.ctx, taskOf.patch!, taskOf.incident!)).rejects.toBeInstanceOf(ForbiddenError);
    await removeDependency(pmo.ctx, taskOf.patch!, taskOf.problem!);
    expect((await getTask(pmo.ctx, taskOf.patch!)).prerequisites.map((p) => p.ref)).toEqual(["T-0001"]);
    await addDependency(pmo.ctx, taskOf.patch!, taskOf.problem!);
    expect((await getTask(pmo.ctx, taskOf.patch!)).prerequisites).toHaveLength(2);
  });
});

describe("manual tasks, groups and comments", () => {
  let groupTask: string;

  it("creates a manual task for a group and lets a member claim it", async () => {
    await expect(createTask(executor.ctx, { title: t("Not allowed") })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createTask(pmo.ctx, { title: t("Bad dates"), startDate: "2027-02-01", dueDate: "2027-01-01" })).rejects.toBeInstanceOf(ValidationError);
    groupTask = await createTask(pmo.ctx, {
      title: t("Review the incident runbook"),
      controlId: fx.controls["3.3.8"],
      targetLevel: 3,
      groupId,
      dueDate: "2027-02-15",
      requiredEvidence: [t("Updated runbook")],
      dependsOnIds: [taskOf.problem!],
    });
    const created = await getTask(pmo.ctx, groupTask);
    expect(created).toMatchObject({ number: 4, status: "todo", group: { code: "TEAM-OPS" }, owner: null });
    expect(created.requiredEvidence[0]!.criterionIds.sort()).toEqual(Object.values(fx.criteria).sort());

    // A group member sees the group's tasks; a non-member with no task:read does not.
    expect((await listTasks(teammate.ctx, { groupId })).map((x) => x.id)).toEqual([groupTask]);
    await expect(claimTask(executor.ctx, groupTask)).rejects.toBeInstanceOf(ForbiddenError);
    await claimTask(teammate.ctx, groupTask);
    expect((await getTask(teammate.ctx, groupTask)).owner?.name).toBe("Omar Teammate");
  });

  it("edits a task and records why the due date moved", async () => {
    await expect(updateTask(teammate.ctx, groupTask, { priority: "high" })).rejects.toBeInstanceOf(ForbiddenError);
    await updateTask(pmo.ctx, groupTask, { priority: "critical", dueDate: "2027-02-20", reason: "Change freeze in mid February" });
    const detail = await getTask(pmo.ctx, groupTask);
    expect(detail).toMatchObject({ priority: "critical", dueDate: "2027-02-20" });
    const log = await o().auditLog.findFirst({ where: { tenantId, entityId: groupTask, action: "task.update", reason: { not: null } } });
    expect(log?.reason).toBe("Change freeze in mid February");
    expect((await notificationsOf(teammate.membershipId, "task.status_changed")).at(-1)!.payload).toMatchObject({ dueDate: "2027-02-20" });
  });

  it("notifies mentioned people, who can then open the task", async () => {
    await addComment(executor.ctx, taskOf.incident!, {
      body: "Nora, can you confirm the escalation contacts?",
      mentions: [outsider.membershipId],
    });
    const [mention] = await notificationsOf(outsider.membershipId, "task.mentioned");
    expect(mention!.payload).toMatchObject({ actorName: "Lama Executor", excerpt: "Nora, can you confirm the escalation contacts?" });
    // The reviewer hears about the comment; the author does not.
    expect(await notificationsOf(reviewer.membershipId, "task.commented")).toHaveLength(1);
    expect(await notificationsOf(executor.membershipId, "task.commented")).toHaveLength(0);

    const detail = await getTask(outsider.ctx, taskOf.incident!);
    expect(detail.comments.map((c) => [c.author.name, c.mentions.map((m) => m.name)])).toEqual([["Lama Executor", ["Nora Outsider"]]]);
    expect(detail.moves).toEqual([]);
    expect(detail.can.update).toBe(false);
  });
});
