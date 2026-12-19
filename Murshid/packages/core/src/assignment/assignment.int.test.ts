import { db, disconnectAll } from "@murshid/db";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "../errors";
import { createTask, getTask } from "../tasks";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { assignmentDecisions, decideAssignment, recommendAssignment, snapshotWorkload, teamHealth } from "./index";

let pmo: TestActor;
let lead33: TestActor;
let faisal: TestActor;
let hessa: TestActor;
let yousef: TestActor;
let mona: TestActor;
let sami: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let opsId: string;

const o = () => db("owner");
const t = (en: string) => ({ ar: en, en });
const NOW = new Date("2027-01-10T09:00:00Z");

async function profile(actor: TestActor, options: { skills?: Record<string, number>; certs?: string[]; capacity?: number; leave?: [string, string] } = {}) {
  await o().tenantMembership.update({ where: { id: actor.membershipId }, data: { departmentId: opsId } });
  await o().userProfile.create({
    data: {
      membershipId: actor.membershipId,
      tenantId,
      capacityHoursPerWeek: options.capacity ?? 40,
      availability: options.leave ? [{ from: options.leave[0], to: options.leave[1], kind: "leave" }] : [],
    },
  });
  for (const [key, level] of Object.entries(options.skills ?? {})) {
    const skill = await o().skill.upsert({
      where: { tenantId_key: { tenantId, key } },
      create: { id: newId(), tenantId, key, name: t(key), category: "itsm" },
      update: {},
    });
    await o().profileSkill.create({ data: { tenantId, membershipId: actor.membershipId, skillId: skill.id, level } });
  }
  for (const code of options.certs ?? []) {
    await o().certification.create({ data: { id: newId(), tenantId, membershipId: actor.membershipId, code } });
  }
}

async function incidentTask(title: string, hours = 16) {
  return createTask(pmo.ctx, {
    title: t(title),
    controlId: fx.controls["3.3.8"],
    targetLevel: 3,
    estimateHours: hours,
    startDate: "2027-01-12",
    dueDate: "2027-02-01",
  });
}

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "Reem PMO" });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  opsId = newId();
  await o().department.create({ data: { id: opsId, tenantId, code: "OPS", name: t("IT Operations") } });
  lead33 = await testActor({ tenantId, roles: [{ role: "domain_owner", scopeType: "domain", scopeId: fx.domains["3.3"]! }], name: "Dana Domain Owner" });
  faisal = await testActor({ tenantId, roles: ["task_executor"], name: "Faisal" });
  hessa = await testActor({ tenantId, roles: ["task_executor"], name: "Hessa" });
  yousef = await testActor({ tenantId, roles: ["task_executor"], name: "Yousef" });
  mona = await testActor({ tenantId, roles: ["task_executor"], name: "Mona" });
  await testActor({ tenantId, roles: ["reviewer"], name: "Rana Reviewer" });
  sami = await testActor({ tenantId, roles: ["control_owner"], name: "Sami Control Owner" });

  await profile(faisal, { skills: { incident_management: 4 }, certs: ["ITIL4"] });
  await profile(hessa, { skills: { incident_management: 2 } });
  await profile(yousef, { skills: { incident_management: 5 }, certs: ["ITIL4"] });
  await profile(mona, { skills: { incident_management: 5 }, certs: ["ITIL4"], leave: ["2027-01-20", "2027-01-31"] });

  await o().controlStatus.create({
    data: {
      id: newId(),
      tenantId,
      controlId: fx.controls["3.3.8"]!,
      frameworkId: fx.frameworkId,
      assessedLevel: 2,
      targetLevel: 3,
      ownerId: sami.membershipId,
      departmentId: opsId,
      requiredSkills: [{ key: "incident_management", level: 3 }],
      certifications: ["ITIL4"],
    },
  });

  // Yousef already carries 180 hours of not-yet-started work: another 16 would pass the 1.2 cap.
  for (const [i, hours] of [70, 60, 50].entries()) {
    const id = newId();
    await o().task.create({
      data: {
        id, tenantId, number: 900 + i, title: t(`Yousef's work ${i + 1}`), status: "todo", priority: i === 0 ? "high" : "low",
        ownerId: yousef.membershipId, estimateHours: hours, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId,
        dueDate: new Date(`2027-01-${20 + i}`),
      },
    });
  }
});

afterAll(() => disconnectAll());

describe("recommendations", () => {
  it("ranks eligible executors with a breakdown and explains who was left out", async () => {
    const taskId = await incidentTask("Write the incident classification matrix");
    const rec = await recommendAssignment(pmo.ctx, taskId, NOW);
    expect(rec.top.map((c) => c.name)).toEqual(["Faisal", "Hessa"]);
    const [best] = rec.top;
    expect(best!.breakdown.skill.value).toBe(1);
    expect(best!.breakdown.certification.value).toBe(1);
    expect(best!.breakdown.fit.value).toBe(0.5); // same department; no history in the domain yet
    expect(best!.reasons).toContain("cert:ITIL4:yes");
    expect(rec.top[1]!.breakdown.skill.value).toBe(0.67);
    expect(Object.fromEntries(rec.excluded.map((e) => [e.name, e.reasons]))).toEqual({
      Mona: ["on_leave"],
      Yousef: ["over_capacity"],
    });
    // Reviewers: the domain owner first; never the control's owner.
    expect(rec.reviewers.map((r) => r.name)).toEqual(["Dana Domain Owner", "Rana Reviewer", "Reem PMO"]);
    expect(rec.canOverride).toBe(true);
    expect((await recommendAssignment(lead33.ctx, taskId, NOW)).canOverride).toBe(false);
    await expect(recommendAssignment(faisal.ctx, taskId, NOW)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("decisions", () => {
  it("records an accepted recommendation", async () => {
    const taskId = await incidentTask("Accept me");
    const result = await decideAssignment(pmo.ctx, taskId, { kind: "executor", chosenId: faisal.membershipId }, NOW);
    expect(result).toMatchObject({ overridden: false, recommendedId: faisal.membershipId });
    const detail = await getTask(pmo.ctx, taskId);
    expect(detail.owner?.name).toBe("Faisal");
    expect(detail.decisions).toEqual([
      expect.objectContaining({ kind: "executor", chosen: expect.objectContaining({ name: "Faisal" }), overridden: false, reason: null }),
    ]);
    const stored = await o().assignmentDecision.findUnique({ where: { id: result.decisionId } });
    expect((stored!.candidates as { ranked: Array<{ name: string }> }).ranked.map((r) => r.name)).toEqual(["Faisal", "Hessa"]);
    expect(stored!.policy).toMatchObject({ capacityCap: 1.2, weights: { skill: 30 } });
  });

  it("requires the override permission and a reason to choose someone else", async () => {
    const taskId = await incidentTask("Override me");
    await expect(decideAssignment(pmo.ctx, taskId, { kind: "executor", chosenId: hessa.membershipId }, NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(
      decideAssignment(lead33.ctx, taskId, { kind: "executor", chosenId: hessa.membershipId, reason: "Hessa is shadowing this control" }, NOW),
    ).rejects.toBeInstanceOf(ForbiddenError);
    const result = await decideAssignment(
      pmo.ctx,
      taskId,
      { kind: "executor", chosenId: hessa.membershipId, reason: "Hessa is shadowing this control to build depth" },
      NOW,
    );
    expect(result.overridden).toBe(true);
    const log = await o().auditLog.findFirst({ where: { tenantId, entityId: taskId, action: "task.update", reason: { not: null } } });
    expect(log?.reason).toBe("Hessa is shadowing this control to build depth");
  });

  it("lets an override set aside capacity, but never eligibility", async () => {
    const taskId = await incidentTask("Edge cases");
    await expect(
      decideAssignment(pmo.ctx, taskId, { kind: "executor", chosenId: sami.membershipId, reason: "He knows the control best" }, NOW),
    ).rejects.toMatchObject({ details: { code: "not_eligible", reasons: ["no_permission"] } });
    const over = await decideAssignment(
      pmo.ctx,
      taskId,
      { kind: "executor", chosenId: yousef.membershipId, reason: "Only Yousef has run the vendor tool before" },
      NOW,
    );
    expect(over.overridden).toBe(true);

    // The reviewer: accept the suggestion; the owner may not review.
    await expect(decideAssignment(pmo.ctx, taskId, { kind: "reviewer", chosenId: yousef.membershipId, reason: "Testing the guard here" }, NOW)).rejects.toMatchObject({
      details: { code: "not_eligible" },
    });
    expect(await decideAssignment(pmo.ctx, taskId, { kind: "reviewer", chosenId: lead33.membershipId }, NOW)).toMatchObject({ overridden: false });
    // Now Dana reviews it, so she cannot be its executor.
    await expect(
      decideAssignment(pmo.ctx, taskId, { kind: "executor", chosenId: lead33.membershipId, reason: "Testing the reviewer guard" }, NOW),
    ).rejects.toMatchObject({ details: { code: "not_eligible" } });
  });

  it("lists decisions for the PMO, overrides alone if asked", async () => {
    const all = await assignmentDecisions(pmo.ctx);
    expect(all.length).toBe(4);
    const overrides = await assignmentDecisions(pmo.ctx, { overridesOnly: true });
    expect(overrides.map((d) => [d.chosen, d.recommended])).toEqual([
      ["Yousef", "Faisal"],
      ["Hessa", "Faisal"],
    ]);
    await expect(assignmentDecisions(faisal.ctx)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("team health", () => {
  it("flags overload and sustained overload, and suggests moving not-started work", async () => {
    // Earlier weeks for Yousef: one above the burnout line, one below.
    for (const [week, load] of [["2026-12-27", 1.3], ["2027-01-03", 1.1]] as const) {
      await o().workloadSnapshot.create({
        data: { tenantId, membershipId: yousef.membershipId, weekStart: new Date(week), loadIndex: load, openHours: load * 160, overdueCount: 0 },
      });
    }
    const health = await teamHealth(pmo.ctx, { now: NOW });
    const y = health.members.find((m) => m.name === "Yousef")!;
    // 180 h + 16 h (the overridden task) of 160 h.
    expect(y.load).toBeCloseTo(1.225, 1);
    expect(y.flags).toEqual(["overloaded"]);
    expect(health.members.find((m) => m.name === "Mona")!.flags).toEqual(["idle"]);
    expect(health.suggestions[0]).toMatchObject({
      task: { ref: "T-0902", priority: "low" },
      from: { name: "Yousef" },
      to: { name: "Faisal" },
    });
    expect(health.suggestions.length).toBe(1);

    // With last week above the line too, it is three weeks in a row: burnout risk.
    await o().workloadSnapshot.update({
      where: { membershipId_weekStart: { membershipId: yousef.membershipId, weekStart: new Date("2027-01-03") } },
      data: { loadIndex: 1.25 },
    });
    const later = await teamHealth(pmo.ctx, { now: NOW });
    expect(later.members.find((m) => m.name === "Yousef")!.flags).toEqual(["overloaded", "burnout_risk"]);
    expect(later.counts.burnout_risk).toBe(1);
    await expect(teamHealth(faisal.ctx, { now: NOW })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("snapshots everyone's load once a week", async () => {
    expect(await snapshotWorkload(tenantId, NOW)).toBe(4);
    expect(await snapshotWorkload(tenantId, NOW)).toBe(4);
    const rows = await o().workloadSnapshot.findMany({ where: { tenantId, weekStart: new Date("2027-01-10") } });
    expect(rows).toHaveLength(4);
    expect(rows.find((r) => r.membershipId === yousef.membershipId)!.loadIndex).toBeCloseTo((70 + 60 + 50 + 16) / 160);
  });
});
