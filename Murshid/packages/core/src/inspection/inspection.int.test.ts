import { db, disconnectAll } from "@murshid/db";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { decideInspection, getInspection, listInspections, proposeGapTasks, respondToItem, scoreInspection, startInspection } from "./index";

const o = () => db("owner");
const AS_OF = new Date("2027-03-15T09:00:00Z");

let pmo: TestActor;
let cio: TestActor;
let reader: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let evidenceId: string;
let inspectionId: string;

const tasksForFixture = () => o().task.count({ where: { tenantId, controlId: { in: Object.values(fx.controls) } } });

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "PMO Lead", settings: { ai: { provider: "mock" } } });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  cio = await testActor({ tenantId, roles: ["cio"], name: "Chief Information Officer" });
  reader = await testActor({ tenantId, roles: ["task_executor"], name: "Executor" });
  await o().controlStatus.createMany({
    data: [
      { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3 },
      { id: newId(), tenantId, controlId: fx.controls["3.3.9"]!, frameworkId: fx.frameworkId, assessedLevel: 1, targetLevel: 3 },
      { id: newId(), tenantId, controlId: fx.controls["3.4.1"]!, frameworkId: fx.frameworkId, assessedLevel: 3, targetLevel: 3 },
    ],
  });
  evidenceId = newId();
  await o().evidence.create({
    data: {
      id: evidenceId,
      tenantId,
      number: 1,
      title: "Incident procedure v3 (approved)",
      kind: "link",
      externalUrl: "https://intranet.example/procedures/incident-v3",
      status: "approved",
      validUntil: new Date("2028-01-01"),
      createdById: pmo.membershipId,
      controls: { create: { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, criterionId: fx.criteria["L3-FORMAL-CONTROLS"]! } },
    },
  });
});

afterAll(() => disconnectAll());

describe("mock inspection", () => {
  it("samples the domain's controls and asks for evidence and answers", async () => {
    await expect(startInspection(reader.ctx, { frameworkId: fx.frameworkId })).rejects.toThrow(/permission/);
    inspectionId = await startInspection(pmo.ctx, { frameworkId: fx.frameworkId, domainId: fx.domains["3.3"] });
    const ins = await getInspection(pmo.ctx, inspectionId);
    expect(ins).toMatchObject({ ref: "INS-0001", status: "in_progress", readiness: null });
    expect(new Set(ins.itemsList.map((i) => i.controlCode))).toEqual(new Set(["3.3.8", "3.3.9"]));
    expect(ins.itemsList.filter((i) => i.kind === "evidence_request").length).toBeGreaterThan(0);
    expect(ins.itemsList.filter((i) => i.kind === "question").length).toBeGreaterThan(0);
    expect(ins.candidates[fx.controls["3.3.8"]!]?.map((e) => e.id)).toEqual([evidenceId]);
  });

  it("scores the answers with the rubric and records gaps, without creating tasks", async () => {
    const ins = await getInspection(pmo.ctx, inspectionId);
    const question = ins.itemsList.find((i) => i.controlCode === "3.3.8" && i.kind === "question")!;
    await respondToItem(pmo.ctx, question.id, {
      response:
        "Incidents are logged in the service desk tool, classified by impact and urgency, escalated to the duty manager when a P1 target is at risk, and every major incident gets a post-incident review within five days.",
      evidenceIds: [evidenceId],
    });
    await expect(respondToItem(pmo.ctx, question.id, { evidenceIds: [newId()] })).rejects.toThrow(/Evidence/);

    const result = await scoreInspection(pmo.ctx, inspectionId, AS_OF);
    expect(result.gaps).toBeGreaterThan(0);
    expect(result.readiness).toBeGreaterThan(0);
    expect(result.readiness).toBeLessThan(1);
    await expect(scoreInspection(pmo.ctx, inspectionId, AS_OF)).rejects.toThrow(/already been scored/);

    const scored = await getInspection(reader.ctx, inspectionId).catch(() => getInspection(pmo.ctx, inspectionId));
    expect(scored.status).toBe("scored");
    expect(scored.itemsList.find((i) => i.id === question.id)).toMatchObject({ score: 3 });
    expect(scored.itemsList.filter((i) => i.controlCode === "3.3.9").every((i) => i.score === 0)).toBe(true);
    expect(scored.gapsList.every((g) => g.status === "open" && g.taskId === null)).toBe(true);
    expect(scored.gapsList.some((g) => g.controlCode === "3.3.9" && g.severity === "high")).toBe(true);
    expect(scored.summary?.en.length).toBeGreaterThan(10);
    expect(await tasksForFixture()).toBe(0);
  });

  it("turns gaps into tasks only after leadership approves", async () => {
    const ins = await getInspection(pmo.ctx, inspectionId);
    const chosen = ins.gapsList.slice(0, 2);
    const requestId = await proposeGapTasks(pmo.ctx, inspectionId, { gapIds: chosen.map((g) => g.id) });
    expect(await tasksForFixture()).toBe(0);
    await expect(proposeGapTasks(pmo.ctx, inspectionId, { gapIds: [chosen[0]!.id] })).rejects.toThrow(/Only open gaps/);

    const outcome = await decideInspection(cio.ctx, requestId, { verdict: "approve" }, AS_OF);
    expect(outcome).toMatchObject({ final: true, status: "approved" });
    expect(await tasksForFixture()).toBe(2);
    const after = await getInspection(pmo.ctx, inspectionId);
    for (const g of after.gapsList.filter((x) => chosen.some((c) => c.id === x.id))) {
      expect(g).toMatchObject({ status: "accepted" });
      const task = await o().task.findUniqueOrThrow({ where: { id: g.taskId! } });
      expect(task.frameworkId).toBe(fx.frameworkId);
      expect((task.description as { en: string }).en).toContain("INS-0001");
      const days = { high: 30, medium: 60, low: 90 }[g.severity];
      expect(task.dueDate!.toISOString().slice(0, 10)).toBe(new Date(AS_OF.getTime() + days * 86_400_000).toISOString().slice(0, 10));
    }
  });

  it("creates nothing when the proposal is rejected", async () => {
    const second = await startInspection(pmo.ctx, { frameworkId: fx.frameworkId });
    await scoreInspection(pmo.ctx, second, AS_OF);
    const gaps = (await getInspection(pmo.ctx, second)).gapsList;
    const requestId = await proposeGapTasks(pmo.ctx, second, { gapIds: [gaps[0]!.id] });
    const before = await tasksForFixture();
    await decideInspection(cio.ctx, requestId, { verdict: "reject", reason: "Covered by the roadmap already" }, AS_OF);
    expect(await tasksForFixture()).toBe(before);
    expect((await getInspection(pmo.ctx, second)).gapsList.every((g) => g.status === "open")).toBe(true);
    expect((await listInspections(pmo.ctx)).map((i) => i.ref)).toEqual(["INS-0002", "INS-0001"]);
  });
});
