import { db, disconnectAll } from "@murshid/db";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { crossImpact, simulateCompletion, simulateSlip } from "./index";

const o = () => db("owner");
const AS_OF = new Date("2027-03-15T09:00:00Z");

let cio: TestActor;
let infra: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let deptId: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
  cio = await testActor({ roles: ["cio"], name: "Chief Information Officer" });
  tenantId = cio.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  infra = await testActor({ tenantId, roles: ["task_executor"], name: "Infra Engineer" });
  deptId = newId();
  await o().department.create({ data: { id: deptId, tenantId, code: "INFRA", name: { ar: "البنية التحتية", en: "Infrastructure" } } });
  await o().tenantMembership.update({ where: { id: infra.membershipId }, data: { departmentId: deptId } });
  await o().controlStatus.createMany({
    data: ["3.3.8", "3.3.9", "3.4.1", "3.4.9"].map((code) => ({ id: newId(), tenantId, controlId: fx.controls[code]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3 })),
  });

  // A second (tenant-scoped) framework, mapped to two ITGF controls; one mapping points at a
  // framework that isn't imported.
  const ecc = newId();
  await o().framework.create({ data: { id: ecc, tenantId, code: "DEMO-ECC", version: "test", name: { ar: "إطار تجريبي", en: "Demo framework" }, issuer: { ar: "", en: "Demo" }, packHash: "y" } });
  const eccDomain = newId();
  await o().frameworkDomain.create({ data: { id: eccDomain, tenantId, frameworkId: ecc, code: "2", title: { ar: "", en: "Defence" }, sortOrder: 1 } });
  const eccControl = newId();
  await o().control.create({ data: { id: eccControl, tenantId, frameworkId: ecc, domainId: eccDomain, code: "2-13-1", title: { ar: "", en: "Incident response" }, sortOrder: 1 } });
  await o().controlMapping.createMany({
    data: [
      { id: newId(), tenantId, fromControlId: fx.controls["3.3.8"]!, toControlId: eccControl, toRef: "DEMO-ECC:2-13-1", relation: "partial", origin: "curated" },
      { id: newId(), tenantId, fromControlId: fx.controls["3.4.9"]!, toControlId: null, toRef: "OTHER:6.3.3", relation: "related", origin: "curated" },
    ],
  });

  // Tasks: the infrastructure team's 3.4.9 task holds up another team's 3.3.8 task.
  const evidence = [{ key: "e1", title: { ar: "دليل", en: "Evidence" }, criterionIds: [fx.criteria["L3-FORMAL-CONTROLS"]!, fx.criteria["L3-KPIS"]!] }];
  const task = (key: string, n: number, control: string, due: string, extra: Record<string, unknown> = {}) => {
    ids[key] = newId();
    return { id: ids[key], tenantId, number: n, title: { ar: key, en: key }, frameworkId: fx.frameworkId, controlId: fx.controls[control]!, targetLevel: 3, status: "todo" as const, dueDate: new Date(due), ...extra };
  };
  await o().task.createMany({
    data: [
      task("patching", 1, "3.4.9", "2027-04-30", { ownerId: infra.membershipId, startDate: new Date("2027-04-01"), requiredEvidence: evidence }),
      task("incident", 2, "3.3.8", "2027-06-30", { ownerId: cio.membershipId, startDate: new Date("2027-05-15"), requiredEvidence: evidence }),
      task("problem", 3, "3.3.9", "2027-05-31", { ownerId: cio.membershipId }),
      task("finished", 4, "3.4.1", "2027-03-01", { ownerId: infra.membershipId, status: "done", completedAt: new Date("2027-02-25") }),
    ],
  });
  await o().taskDependency.create({ data: { tenantId, taskId: ids.incident!, dependsOnId: ids.patching! } });
});

afterAll(() => disconnectAll());

describe("what-if simulator", () => {
  it("projects maturity when chosen tasks are done", async () => {
    const r = await simulateCompletion(cio.ctx, { frameworkId: fx.frameworkId, taskIds: [ids.patching!, ids.incident!] }, AS_OF);
    expect(r.framework.before).toBe(2);
    expect(r.withoutCriteria).toBe(0);
    expect(r.framework.after).toBeGreaterThan(2);
    expect(r.controls.map((c) => [c.label, c.before, c.after]).sort()).toEqual([
      ["3.3.8", 2, 3],
      ["3.4.9", 2, 3],
    ]);
  });

  it("slips a team's tasks and pushes their dependents, never moving finished work", async () => {
    const r = await simulateSlip(cio.ctx, { frameworkId: fx.frameworkId, team: { kind: "department", id: deptId }, months: 2 }, AS_OF);
    expect(r.teamTasks).toBe(1);
    const byRef = Object.fromEntries(r.shifted.map((s) => [s.ref, s]));
    expect(byRef["T-0001"]).toMatchObject({ oldDue: "2027-04-30", newDue: "2027-06-30", cause: "slipped" });
    // The dependent may not start before the day after its prerequisite's new due date.
    expect(byRef["T-0002"]).toMatchObject({ oldDue: "2027-06-30", cause: "dependency" });
    expect(byRef["T-0002"]!.newDue > "2027-06-30").toBe(true);
    expect(byRef["T-0003"]).toBeUndefined();
    expect(byRef["T-0004"]).toBeUndefined();
    expect(r.pushedByDependency).toBe(1);
    expect(r.finishBefore).toBe("2027-06-30");
    expect(r.finishAfter).toBe(byRef["T-0002"]!.newDue);
  });
});

describe("cross-impact map", () => {
  it("ranks tasks that serve more than one framework", async () => {
    const r = await crossImpact(cio.ctx);
    // Global mappings (from imported packs, in other test files) are visible to every tenant.
    expect(r.mappings).toBe(2 + (await o().controlMapping.count({ where: { tenantId: null } })));
    expect(r.matrix).toEqual(
      expect.arrayContaining([
        { from: "SAMA-ITGF", to: "DEMO-ECC", count: 1 },
        { from: "SAMA-ITGF", to: "OTHER", count: 1 },
      ]),
    );
    expect(r.tasks.map((t) => [t.ref, t.frameworks])).toEqual(
      expect.arrayContaining([
        ["T-0001", ["SAMA-ITGF", "OTHER"]],
        ["T-0002", ["SAMA-ITGF", "DEMO-ECC"]],
      ]),
    );
    expect(r.tasks.find((t) => t.ref === "T-0001")!.refs).toEqual([{ ref: "OTHER:6.3.3", relation: "related", resolved: false }]);
    expect(r.tasks.some((t) => t.ref === "T-0003" || t.ref === "T-0004")).toBe(false);
  });
});
