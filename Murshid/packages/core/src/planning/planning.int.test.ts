import { db, disconnectAll } from "@murshid/db";
import { newId, SodViolationError } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approvalHistory, approvalInbox, getApprovalRequest, NotApproverError } from "../approvals";
import { createItgfFixture, grantCustomRole, refreshContext, testActor, type ItgfFixture, type TestActor } from "../testing";
import {
  createGoal,
  currentRoadmapId,
  decideRoadmap,
  deleteRoadmapItem,
  generateRoadmap,
  getRoadmap,
  listGoals,
  submitRoadmap,
  updateQuickWin,
  updateRoadmapItem,
  withdrawRoadmap,
} from "./index";

let pmo: TestActor;
let consultant: TestActor;
let cio: TestActor;
let both: TestActor;
let reader: TestActor;
let fx: ItgfFixture;
let goalId: string;
let v1: string;
let v1Request: string;

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "PMO Lead", settings: { ai: { provider: "mock" } } });
  const tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  consultant = await testActor({ tenantId, roles: ["external_consultant"], name: "Consultant" });
  cio = await testActor({ tenantId, roles: ["cio"], name: "Chief Information Officer" });
  both = await testActor({ tenantId, roles: ["external_consultant", "cio"], name: "Consultant And CIO" });
  reader = await testActor({ tenantId, roles: ["control_owner"], name: "Reader" });

  // Live maturity: 3.3.8 at 2, 3.3.9 at 1, 3.4.1 at target, 3.4.9 not assessed.
  const levels: Record<string, number> = { "3.3.8": 2, "3.3.9": 1, "3.4.1": 3 };
  await db("owner").controlStatus.createMany({
    data: Object.entries(levels).map(([code, level]) => ({
      id: newId(),
      tenantId,
      controlId: fx.controls[code]!,
      frameworkId: fx.frameworkId,
      assessedLevel: level,
      targetLevel: 3,
    })),
  });
});

afterAll(() => disconnectAll());

describe("goals and roadmap generation", () => {
  it("creates a goal and drafts a roadmap from live maturity", async () => {
    goalId = await createGoal(pmo.ctx, {
      frameworkIds: [fx.frameworkId],
      statement: { ar: "المستوى الثالث في كل المجالات", en: "Level 3 everywhere" },
      targetLevel: 3,
      deadline: "2027-12-31",
    });
    await expect(createGoal(reader.ctx, { frameworkIds: [fx.frameworkId], statement: { ar: "x", en: "x" }, targetLevel: 3, deadline: "2027-12-31" })).rejects.toThrow(/permission/);

    v1 = await generateRoadmap(pmo.ctx, goalId, { startDate: "2027-01-01" });
    const r = await getRoadmap(reader.ctx, v1);
    expect(r).toMatchObject({ version: 1, status: "draft", aiGenerated: true, canEdit: false });
    expect(r.phases.map((p) => [p.name.en, p.startDate.toISOString().slice(0, 10), p.endDate.toISOString().slice(0, 10)])).toEqual([
      ["Foundations", "2027-01-01", "2027-04-30"],
      ["Implementation", "2027-05-01", "2027-08-31"],
      ["Monitoring and KPIs", "2027-09-01", "2027-12-31"],
    ]);
    const items = r.phases.flatMap((p) => p.milestones.flatMap((m) => m.items));
    expect(items).toHaveLength(6);
    // Dependencies resolve to items, and only controls below target are planned.
    const implement33 = items.find((i) => i.title.en.includes("Implement formal controls in domain 3.3"))!;
    expect(implement33.dependsOn.map((d) => d.title.en)).toEqual(["Document and approve policies and procedures for domain 3.3"]);
    expect(implement33.controls.map((c) => c.code)).toEqual(["3.3.8", "3.3.9"]);
    expect(items.some((i) => i.controls.some((c) => c.code === "3.4.1"))).toBe(false);
    expect(r.uncovered).toEqual([]);
    const lastMilestone = r.phases[2]!.milestones[0]!;
    expect(lastMilestone.targetLevels.map((t) => [t.code, t.level]).sort()).toEqual([["3.3.8", 3], ["3.3.9", 3], ["3.4.9", 3]]);
    // One quick win: 3.3.8 is one level from target; 3.3.9 and 3.4.9 are not quick.
    expect(r.quickWins.map((q) => [q.controls.map((c) => c.code), q.impact, q.effort, q.score, q.quadrant])).toEqual([
      [["3.3.8"], 1, 2, 0.5, "quick_win"],
    ]);
    expect((await listGoals(reader.ctx))[0]).toMatchObject({ id: goalId, roadmaps: [{ id: v1, status: "draft" }] });
  });

  it("lets the consultant edit a draft and records the AI output as modified", async () => {
    const r = await getRoadmap(consultant.ctx, v1);
    expect(r.canEdit).toBe(true);
    const items = r.phases.flatMap((p) => p.milestones.flatMap((m) => m.items));
    const first = items[0]!;
    await updateRoadmapItem(consultant.ctx, first.id, { effortDays: 12, title: { ar: "توثيق السياسات", en: "Document the policies" } });
    // Deleting an item removes it from the items that depended on it.
    await deleteRoadmapItem(consultant.ctx, first.id);
    await updateQuickWin(consultant.ctx, r.quickWins[0]!.id, { effortDays: 4 });
    const after = await getRoadmap(consultant.ctx, v1);
    const left = after.phases.flatMap((p) => p.milestones.flatMap((m) => m.items));
    expect(left).toHaveLength(5);
    expect(left.flatMap((i) => i.dependsOn.map((d) => d.id))).not.toContain(first.id);
    expect(after.quickWins[0]).toMatchObject({ effort: 4, score: 0.25 });
    const ai = await db("owner").aiInteraction.findFirstOrThrow({ where: { feature: "roadmap.generate", tenantId: pmo.ctx.tenantId } });
    expect(ai.humanDecision).toBe("modified");
    await expect(updateRoadmapItem(reader.ctx, left[0]!.id, { effortDays: 1 })).rejects.toThrow(/permission/);
  });
});

describe("roadmap approval", () => {
  it("routes a submitted roadmap through consultant review, then the CIO", async () => {
    v1Request = await submitRoadmap(pmo.ctx, v1);
    expect((await getRoadmap(pmo.ctx, v1)).status).toBe("proposed");
    await expect(updateRoadmapItem(consultant.ctx, (await getRoadmap(pmo.ctx, v1)).phases[1]!.milestones[0]!.items[0]!.id, { effortDays: 3 })).rejects.toThrow(/draft/);
    // The AI decision stays "modified": submission records "accepted" only for untouched drafts.
    const ai = await db("owner").aiInteraction.findFirstOrThrow({ where: { feature: "roadmap.generate", tenantId: pmo.ctx.tenantId } });
    expect(ai.humanDecision).toBe("modified");

    expect((await approvalInbox(consultant.ctx)).map((r) => r.id)).toEqual([v1Request]);
    expect(await approvalInbox(cio.ctx)).toEqual([]);
    expect(await approvalInbox(pmo.ctx)).toEqual([]);
    await expect(decideRoadmap(cio.ctx, v1Request, { verdict: "approve" })).rejects.toBeInstanceOf(NotApproverError);

    const first = await decideRoadmap(consultant.ctx, v1Request, { verdict: "approve", reason: "Reviewed" });
    expect(first).toMatchObject({ status: "pending", currentStep: 1, final: false });
    expect((await approvalInbox(cio.ctx)).map((r) => r.id)).toEqual([v1Request]);
    expect(await approvalInbox(consultant.ctx)).toEqual([]);

    const second = await decideRoadmap(cio.ctx, v1Request, { verdict: "approve" });
    expect(second).toMatchObject({ status: "approved", final: true });
    const r = await getRoadmap(reader.ctx, v1);
    expect(r.status).toBe("approved");
    expect(r.approvedAt).toBeInstanceOf(Date);
    expect(r.approval?.steps.map((s) => s.state)).toEqual(["done", "done"]);
    expect(r.approval?.decisions.map((d) => [d.approverName, d.verdict])).toEqual([
      ["Consultant", "approve"],
      ["Chief Information Officer", "approve"],
    ]);
    expect(await currentRoadmapId(reader.ctx, goalId)).toBe(v1);
    await expect(decideRoadmap(cio.ctx, v1Request, { verdict: "approve" })).rejects.toThrow(/not awaiting approval/);

    // The decisions and the state change are in the audit log with their reason.
    const audit = await db("owner").auditLog.findMany({
      where: { tenantId: pmo.ctx.tenantId, entityType: "roadmap", entityId: v1, action: "roadmap.update" },
      orderBy: { id: "asc" },
    });
    expect(audit.map((a) => a.reason)).toContain("Roadmap approval decision");
    expect((await approvalHistory(consultant.ctx)).map((h) => h.id)).toContain(v1Request);
  });

  it("never lets the requester approve, and needs an override to approve two steps", async () => {
    const v2 = await generateRoadmap(consultant.ctx, goalId, { startDate: "2027-01-01" });
    const request = await submitRoadmap(consultant.ctx, v2);
    const ai = await db("owner").aiInteraction.findMany({ where: { feature: "roadmap.generate", tenantId: pmo.ctx.tenantId }, orderBy: { createdAt: "asc" } });
    expect(ai[1]!.humanDecision).toBe("accepted");

    // The consultant asked for it, so it is not in their inbox, and an override does not help.
    expect(await approvalInbox(consultant.ctx)).toEqual([]);
    await expect(
      decideRoadmap(consultant.ctx, request, { verdict: "approve", overrideReason: "I am sure" }),
    ).rejects.toBeInstanceOf(SodViolationError);

    await decideRoadmap(both.ctx, request, { verdict: "approve" });
    const view = await getApprovalRequest(both.ctx, request);
    expect(view).toMatchObject({ canDecide: true, repeatApprover: true, currentStep: 1 });
    await expect(decideRoadmap(both.ctx, request, { verdict: "approve" })).rejects.toBeInstanceOf(SodViolationError);
    // An override needs sod:override, which only a custom role grants.
    await expect(
      decideRoadmap(both.ctx, request, { verdict: "approve", overrideReason: "The CIO deputy is on leave" }),
    ).rejects.toMatchObject({ code: "override_forbidden" });
    await grantCustomRole(both.ctx.tenantId, both.membershipId, "sod_officer", ["sod:override"]);
    await refreshContext(both);
    const done = await decideRoadmap(both.ctx, request, { verdict: "approve", overrideReason: "The CIO deputy is on leave" });
    expect(done.status).toBe("approved");

    // Approving v2 supersedes v1.
    expect((await getRoadmap(reader.ctx, v1)).status).toBe("superseded");
    expect(await currentRoadmapId(reader.ctx, goalId)).toBe(v2);
    const decisions = await db("owner").approvalDecision.findMany({ where: { requestId: request }, orderBy: { stepIndex: "asc" } });
    expect(decisions.map((d) => d.sodOverrideReason)).toEqual([null, "The CIO deputy is on leave"]);
    const override = await db("owner").auditLog.findFirst({ where: { tenantId: pmo.ctx.tenantId, action: "sod.override", entityId: request } });
    expect(override?.reason).toBe("The CIO deputy is on leave");
  });

  it("returns a rejected roadmap to draft and supports withdrawal", async () => {
    const v3 = await generateRoadmap(pmo.ctx, goalId, { startDate: "2027-01-01" });
    let request = await submitRoadmap(pmo.ctx, v3);
    await expect(decideRoadmap(consultant.ctx, request, { verdict: "reject" })).rejects.toThrow(/reason/i);
    const out = await decideRoadmap(consultant.ctx, request, { verdict: "reject", reason: "Too much effort in Q2" });
    expect(out).toMatchObject({ status: "rejected", final: true, currentStep: 0 });
    let r = await getRoadmap(pmo.ctx, v3);
    expect(r.status).toBe("draft");
    expect(r.approval?.status).toBe("rejected");
    expect(r.approval?.steps.map((s) => s.state)).toEqual(["rejected", "waiting"]);
    expect(await currentRoadmapId(reader.ctx, goalId)).not.toBe(v3);

    request = await submitRoadmap(pmo.ctx, v3);
    await withdrawRoadmap(pmo.ctx, v3);
    r = await getRoadmap(pmo.ctx, v3);
    expect(r.status).toBe("draft");
    const row = await db("owner").approvalRequest.findUniqueOrThrow({ where: { id: request } });
    expect(row.status).toBe("cancelled");
    expect(await approvalInbox(consultant.ctx)).toEqual([]);
  });

  it("withdraws an older proposal of the same goal when a newer version is submitted", async () => {
    const older = await generateRoadmap(pmo.ctx, goalId, { startDate: "2027-01-01" });
    const olderRequest = await submitRoadmap(pmo.ctx, older);
    const newer = await generateRoadmap(pmo.ctx, goalId, { startDate: "2027-02-01" });
    const newerRequest = await submitRoadmap(pmo.ctx, newer);
    expect((await getRoadmap(pmo.ctx, older)).status).toBe("draft");
    expect((await db("owner").approvalRequest.findUniqueOrThrow({ where: { id: olderRequest } })).status).toBe("cancelled");
    expect((await approvalInbox(consultant.ctx)).map((r) => r.id)).toEqual([newerRequest]);
    await withdrawRoadmap(pmo.ctx, newer);
  });

  it("keeps decisions append-only for the app role", async () => {
    const tenantId = pmo.ctx.tenantId;
    const { withTenant } = await import("@murshid/db");
    await expect(
      withTenant({ tenantId, userId: pmo.userId, actorType: "user", requestId: newId() }, (tx) =>
        tx.approvalDecision.updateMany({ where: { requestId: v1Request }, data: { reason: "changed" } }),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});
