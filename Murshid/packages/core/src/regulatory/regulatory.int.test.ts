import { db, disconnectAll } from "@murshid/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotApproverError } from "../approvals";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { analyseUpdate, decideImpact, decideUpdate, getUpdate, listUpdates, registerUpdate, submitUpdate } from "./index";

const o = () => db("owner");
const NOW = new Date("2027-03-15T09:00:00Z");

let pmo: TestActor;
let cco: TestActor;
let cio: TestActor;
let fx: ItgfFixture;
let tenantId: string;

const circular = {
  issuer: "SAMA",
  referenceNumber: "DEMO-2027-01",
  title: { ar: "تعميم تجريبي: إدارة الحوادث والتحديثات", en: "Demo circular: incident and patch management" },
  summary: {
    ar: "تعميم خيالي لأغراض العرض: تقصير مدة الإبلاغ عن الحوادث الجسيمة وتسريع تطبيق التحديثات الأمنية الحرجة.",
    en: "A fictional circular for the demo: shorter reporting of major incidents and faster deployment of critical security patches.",
  },
  issuedOn: "2027-03-01",
  effectiveOn: "2027-05-01",
};

const fixtureTasks = () => o().task.count({ where: { tenantId, controlId: { in: Object.values(fx.controls) } } });

beforeAll(async () => {
  pmo = await testActor({ roles: ["pmo"], name: "PMO Lead", settings: { ai: { provider: "mock" } } });
  tenantId = pmo.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  cco = await testActor({ tenantId, roles: ["cro_cco"], name: "Chief Compliance Officer" });
  cio = await testActor({ tenantId, roles: ["cio"], name: "Chief Information Officer" });
});

afterAll(() => disconnectAll());

describe("regulatory watch", () => {
  it("registers an update as working text and checks its dates", async () => {
    await expect(registerUpdate(cio.ctx, { ...circular, frameworkId: fx.frameworkId })).rejects.toThrow(/permission/);
    await expect(registerUpdate(pmo.ctx, { ...circular, effectiveOn: "2027-02-01" })).rejects.toThrow(/effective date/);
    const id = await registerUpdate(pmo.ctx, { ...circular, frameworkId: fx.frameworkId });
    const u = await getUpdate(pmo.ctx, id);
    expect(u).toMatchObject({ ref: "REG-0001", status: "registered", textStatus: "working", issuer: "SAMA" });
  });

  it("creates tasks for accepted impacts only after the compliance officer approves", async () => {
    const { id } = (await listUpdates(pmo.ctx))[0]!;
    await expect(submitUpdate(pmo.ctx, id)).rejects.toThrow(/Analyse the update/);
    const proposed = await analyseUpdate(pmo.ctx, id);
    expect(proposed).toBeGreaterThan(0);
    let u = await getUpdate(pmo.ctx, id);
    expect(u.status).toBe("analysed");
    const codes = u.impactList.map((i) => i.controlRef);
    expect(codes).toEqual(expect.arrayContaining(["SAMA-ITGF:3.3.8", "SAMA-ITGF:3.4.9"]));
    expect(u.impactList.every((i) => i.decision === "proposed" && i.proposedTasks.length > 0)).toBe(true);

    await expect(submitUpdate(pmo.ctx, id)).rejects.toThrow(/Accept or reject every proposed impact/);
    for (const impact of u.impactList) await decideImpact(pmo.ctx, impact.id, { decision: impact.controlRef === "SAMA-ITGF:3.3.8" ? "accepted" : "rejected" });
    const requestId = await submitUpdate(pmo.ctx, id);
    expect((await getUpdate(pmo.ctx, id)).status).toBe("in_review");
    await expect(analyseUpdate(pmo.ctx, id)).rejects.toThrow(/already in review/);
    expect(await fixtureTasks()).toBe(0);

    await expect(decideUpdate(cio.ctx, requestId, { verdict: "approve" }, NOW)).rejects.toBeInstanceOf(NotApproverError);
    expect(await fixtureTasks()).toBe(0);
    const outcome = await decideUpdate(cco.ctx, requestId, { verdict: "approve" }, NOW);
    expect(outcome).toMatchObject({ final: true, status: "approved" });

    u = await getUpdate(pmo.ctx, id);
    expect(u.status).toBe("approved");
    const accepted = u.impactList.find((i) => i.controlRef === "SAMA-ITGF:3.3.8")!;
    const rejected = u.impactList.find((i) => i.controlRef === "SAMA-ITGF:3.4.9")!;
    expect(accepted.tasks.length).toBe(accepted.proposedTasks.length);
    expect(rejected.tasks).toEqual([]);
    const tasks = await o().task.findMany({ where: { id: { in: accepted.tasks.map((t) => t.id) } } });
    expect(tasks.every((t) => t.controlId === fx.controls["3.3.8"] && t.frameworkId === fx.frameworkId)).toBe(true);
    // Due dates never pass the effective date.
    expect(tasks.every((t) => t.dueDate!.toISOString().slice(0, 10) <= circular.effectiveOn)).toBe(true);
    expect(tasks.every((t) => (t.description as { en: string }).en.includes("REG-0001 (SAMA DEMO-2027-01)"))).toBe(true);
    expect(await fixtureTasks()).toBe(accepted.proposedTasks.length);
  });

  it("creates nothing when the update is rejected, and lets it be analysed again", async () => {
    const id = await registerUpdate(pmo.ctx, { ...circular, referenceNumber: "DEMO-2027-02", frameworkId: fx.frameworkId });
    await analyseUpdate(pmo.ctx, id);
    for (const impact of (await getUpdate(pmo.ctx, id)).impactList) await decideImpact(pmo.ctx, impact.id, { decision: "accepted" });
    const requestId = await submitUpdate(pmo.ctx, id);
    const before = await fixtureTasks();
    await decideUpdate(cco.ctx, requestId, { verdict: "reject", reason: "Wait for the final text" }, NOW);
    expect(await fixtureTasks()).toBe(before);
    const u = await getUpdate(pmo.ctx, id);
    expect(u.status).toBe("analysed");
    expect(u.impactList.every((i) => i.tasks.length === 0)).toBe(true);
    expect(await analyseUpdate(pmo.ctx, id)).toBeGreaterThanOrEqual(0);
  });
});
