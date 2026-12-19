import { db, disconnectAll } from "@murshid/db";
import { SodViolationError } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestSupportingDocument } from "../knowledge";
import {
  createItgfFixture,
  refreshContext,
  setTenantSettings,
  testActor,
  textFile,
  type ItgfFixture,
  type TestActor,
} from "../testing";
import {
  confirmLevel,
  controlMaturity,
  createAssessment,
  generateQuestions,
  getAssessment,
  getControlAssessment,
  listAssessments,
  maturityHeatmap,
  saveAnswers,
  setControlOwnership,
  suggestLevel,
} from "./index";

let consultant: TestActor;
let owner: TestActor;
let domainOwner: TestActor;
let otherDomainOwner: TestActor;
let fx: ItgfFixture;
let assessmentId: string;
let ca338: string;

beforeAll(async () => {
  consultant = await testActor({ roles: ["external_consultant"], name: "Consultant One", settings: { ai: { provider: "mock" } } });
  const tenantId = consultant.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  owner = await testActor({ tenantId, roles: ["control_owner"], name: "Control Owner" });
  domainOwner = await testActor({
    tenantId,
    name: "Domain Owner",
    roles: ["control_owner", { role: "domain_owner", scopeType: "domain", scopeId: fx.domains["3.3"]! }],
  });
  otherDomainOwner = await testActor({
    tenantId,
    roles: [{ role: "domain_owner", scopeType: "domain", scopeId: fx.domains["3.4"]! }],
  });
});

afterAll(() => disconnectAll());

describe("assessment wizard", () => {
  it("creates an assessment over the chosen domains with default targets", async () => {
    assessmentId = await createAssessment(consultant.ctx, {
      frameworkId: fx.frameworkId,
      title: { ar: "تقييم ٢٠٢٦", en: "2026 assessment" },
      domainCodes: ["3.3"],
    });
    const a = await getAssessment(consultant.ctx, assessmentId);
    expect(a.controls.map((c) => [c.code, c.status, c.targetLevel])).toEqual([
      ["3.3.8", "open", 3],
      ["3.3.9", "open", 3],
    ]);
    ca338 = a.controls[0]!.id;
    expect((await listAssessments(owner.ctx))[0]).toMatchObject({ id: assessmentId, controls: 2, confirmed: 0 });
  });

  it("generates questions, keeps answered ones when regenerated, and validates answers", async () => {
    expect(await generateQuestions(consultant.ctx, ca338)).toBe(4);
    let detail = await getControlAssessment(consultant.ctx, ca338);
    expect(detail.questions.map((q) => [q.key, q.level, q.criterionCode])).toEqual([
      ["activity_performed", 1, null],
      ["owner_assigned", 2, null],
      ["l3_formal_controls", 3, "L3-FORMAL-CONTROLS"],
      ["l3_kpis", 3, "L3-KPIS"],
    ]);
    await expect(saveAnswers(consultant.ctx, ca338, [{ key: "owner_assigned", answer: "partial" }])).rejects.toThrow(/yes\/no/);
    await expect(saveAnswers(consultant.ctx, ca338, [{ key: "nope", answer: "yes" }])).rejects.toThrow(/Unknown question/);
    await saveAnswers(consultant.ctx, ca338, [{ key: "activity_performed", answer: "yes", note: "Since 2023" }]);
    expect(await generateQuestions(consultant.ctx, ca338)).toBe(3);
    await saveAnswers(consultant.ctx, ca338, [
      { key: "owner_assigned", answer: "yes" },
      { key: "l3_formal_controls", answer: "yes" },
      { key: "l3_kpis", answer: "partial" },
    ]);
    detail = await getControlAssessment(consultant.ctx, ca338);
    expect(detail.questions.find((q) => q.key === "activity_performed")).toMatchObject({ answer: "yes", note: "Since 2023" });
  });

  it("accepts a supporting document for the control", async () => {
    const result = await ingestSupportingDocument(consultant.ctx, {
      controlKey: "SAMA-ITGF:3.3.8",
      title: "Incident procedure v2",
      ...textFile("Incident procedure\nAll incidents are logged in the ITSM tool and reviewed weekly by the operations manager."),
    });
    expect(result.status).toBe("ready");
    const detail = await getControlAssessment(consultant.ctx, ca338);
    expect(detail.uploads.map((u) => u.title)).toEqual(["Incident procedure v2"]);
  });

  it("suggests a level from the answers without changing the control's status", async () => {
    expect(await suggestLevel(consultant.ctx, ca338)).toBe(2);
    const detail = await getControlAssessment(consultant.ctx, ca338);
    expect(detail.status).toBe("suggested");
    expect(detail.ai.level).toBe(2);
    expect(detail.ai.gaps.map((g) => g.en)).toEqual(["Meet the criterion: Key performance indicators are defined and measured."]);
    expect(detail.criteria.find((c) => c.code === "L3-KPIS")?.aiResult).toBe("partial");
    expect(await db("owner").controlStatus.count({ where: { controlId: fx.controls["3.3.8"]! } })).toBe(0);
  });

  it("enforces scope and segregation of duties when confirming", async () => {
    await setControlOwnership(consultant.ctx, fx.controls["3.3.8"]!, { ownerId: domainOwner.membershipId });
    const input = { level: 2, rationale: "Documented and owned; KPIs not yet measured.", gaps: ["Define incident KPIs"] };

    await expect(confirmLevel(owner.ctx, ca338, input)).rejects.toThrow(/assessment:confirm/);
    await expect(confirmLevel(otherDomainOwner.ctx, ca338, input)).rejects.toThrow(/assessment:confirm/);
    // The domain owner may confirm in domain 3.3, but not a control they own.
    await expect(confirmLevel(domainOwner.ctx, ca338, input)).rejects.toBeInstanceOf(SodViolationError);
    const detail = await getControlAssessment(domainOwner.ctx, ca338);
    expect(detail.sodConflict).toBe(true);
    expect(detail.canConfirm).toBe(true);
  });

  it("confirms the level, updates live status, records the AI decision and writes snapshots", async () => {
    const detail = await getControlAssessment(consultant.ctx, ca338);
    await confirmLevel(consultant.ctx, ca338, {
      level: 2,
      rationale: "Documented and owned; KPIs not yet measured.",
      gaps: ["Define incident KPIs"],
      criteria: detail.criteria.map((c) => ({ criterionId: c.id, result: c.code === "L3-KPIS" ? "partial" : "met" })),
    });
    const status = await db("owner").controlStatus.findFirstOrThrow({ where: { controlId: fx.controls["3.3.8"]! } });
    expect(status).toMatchObject({ assessedLevel: 2, targetLevel: 3, lastAssessmentId: assessmentId, ownerId: domainOwner.membershipId });
    const ca = await db("owner").controlAssessment.findUniqueOrThrow({ where: { id: ca338 } });
    expect(ca).toMatchObject({ status: "confirmed", currentLevel: 2, confirmedById: consultant.membershipId });
    const interaction = await db("owner").aiInteraction.findUniqueOrThrow({ where: { id: ca.aiInteractionId! } });
    expect(interaction).toMatchObject({ humanDecision: "accepted", decidedById: consultant.membershipId });
    const snapshots = await db("owner").maturitySnapshot.findMany({ where: { tenantId: consultant.ctx.tenantId }, orderBy: { scope: "asc" } });
    expect(snapshots.map((s) => [s.scope, s.level, s.atTarget])).toEqual([
      ["control", 2, 0],
      ["domain", 2, 0],
      ["framework", 2, 0],
    ]);
    const audit = await db("owner").auditLog.findMany({
      where: { tenantId: consultant.ctx.tenantId, entityType: "control_assessment", entityId: ca338, action: "control_assessment.update" },
    });
    expect(audit.some((a) => a.reason === "Maturity level confirmed")).toBe(true);
  });

  it("allows the owner to confirm once the tenant relaxes the rule", async () => {
    const ca339 = (await getAssessment(consultant.ctx, assessmentId)).controls[1]!.id;
    await setControlOwnership(consultant.ctx, fx.controls["3.3.9"]!, { ownerId: domainOwner.membershipId });
    await setTenantSettings(consultant.ctx.tenantId, { ai: { provider: "mock" }, sod: { relaxed: ["assessor_control_owner"] } });
    await refreshContext(domainOwner);
    await confirmLevel(domainOwner.ctx, ca339, { level: 3, rationale: "All level 3 criteria evidenced." });
    expect((await getAssessment(consultant.ctx, assessmentId)).summary.status).toBe("completed");
    await expect(generateQuestions(consultant.ctx, ca339)).rejects.toThrow(/completed/);
  });
});

describe("heat map", () => {
  it("shows current versus target by domain, with filters and drill-down", async () => {
    await refreshAll();
    const map = await maturityHeatmap(owner.ctx, fx.frameworkId);
    expect(map.overall).toMatchObject({ level: 2.5, target: 3, atTarget: 0.25, assessed: 2, total: 4 });
    const ops = map.domains.find((d) => d.code === "3.3")!;
    expect(ops.aggregate).toMatchObject({ level: 2.5, atTarget: 0.5 });
    expect(ops.controls.map((c) => [c.code, c.level, c.gap, c.ownerName])).toEqual([
      ["3.3.8", 2, 1, "Domain Owner"],
      ["3.3.9", 3, 0, "Domain Owner"],
    ]);
    const unowned = await maturityHeatmap(owner.ctx, fx.frameworkId, { ownerId: owner.membershipId });
    expect(unowned.domains).toEqual([]);

    const drill = await controlMaturity(owner.ctx, fx.controls["3.3.8"]!);
    expect(drill).toMatchObject({ level: 2, target: 3, ownerName: "Domain Owner", latest: { level: 2, confirmedBy: "Consultant One" } });
    expect(drill.history.map((h) => h.level)).toEqual([2]);
  });
});

async function refreshAll() {
  for (const a of [consultant, owner, domainOwner]) await refreshContext(a);
}
