import { db, disconnectAll } from "@murshid/db";
import { readWorkbook } from "@murshid/integrations";
import { newId } from "@murshid/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItgfFixture, testActor, type ItgfFixture, type TestActor } from "../testing";
import { boardDashboard, exportReport, rebuildRollup, reportModel, snapshotMaturity, type RollupRow } from "./index";

/**
 * Rollups are a read model: they must equal the same figures counted straight from the raw
 * tables (PLAN 5.1, "read-model correctness against raw queries").
 */

const NOW = new Date("2027-03-15T09:00:00Z"); // 12:00 in Riyadh
const TODAY = "2027-03-15";
const o = () => db("owner");

let cio: TestActor;
let alice: TestActor;
let bob: TestActor;
let reader: TestActor;
let fx: ItgfFixture;
let tenantId: string;
let ops: string;
let risk: string;

beforeAll(async () => {
  cio = await testActor({ roles: ["cio"], name: "Chief Information Officer" });
  tenantId = cio.ctx.tenantId;
  fx = await createItgfFixture(tenantId);
  alice = await testActor({ tenantId, roles: ["task_executor"], name: "Alice Example" });
  bob = await testActor({ tenantId, roles: ["task_executor"], name: "Bob Example" });
  reader = await testActor({ tenantId, roles: ["task_executor"], name: "No Reports" });
  ops = newId();
  risk = newId();
  await o().department.createMany({
    data: [
      { id: ops, tenantId, code: "OPS", name: { ar: "العمليات", en: "Operations" } },
      { id: risk, tenantId, code: "RISK", name: { ar: "المخاطر", en: "Risk" } },
    ],
  });
  await o().tenantMembership.update({ where: { id: alice.membershipId }, data: { departmentId: ops } });
  await o().tenantMembership.update({ where: { id: bob.membershipId }, data: { departmentId: risk } });
  await o().controlStatus.createMany({
    data: [
      { id: newId(), tenantId, controlId: fx.controls["3.3.8"]!, frameworkId: fx.frameworkId, assessedLevel: 2, targetLevel: 3, ownerId: alice.membershipId, departmentId: ops },
      { id: newId(), tenantId, controlId: fx.controls["3.3.9"]!, frameworkId: fx.frameworkId, assessedLevel: 3, targetLevel: 3, ownerId: alice.membershipId, departmentId: ops },
      { id: newId(), tenantId, controlId: fx.controls["3.4.9"]!, frameworkId: fx.frameworkId, assessedLevel: 1, targetLevel: 3, ownerId: bob.membershipId, departmentId: risk },
    ],
  });
  const task = (n: number, status: string, extra: Record<string, unknown>) => ({
    id: newId(),
    tenantId,
    number: n,
    title: { ar: `مهمة ${n}`, en: `Task ${n}` },
    frameworkId: fx.frameworkId,
    controlId: fx.controls["3.3.8"]!,
    status: status as "todo",
    ...extra,
  });
  await o().task.createMany({
    data: [
      task(1, "todo", { ownerId: alice.membershipId, dueDate: new Date("2027-03-01") }),
      task(2, "in_progress", { ownerId: alice.membershipId, dueDate: new Date("2027-04-01") }),
      task(3, "blocked", { ownerId: bob.membershipId, dueDate: new Date("2027-03-10") }),
      task(4, "todo", { frameworkId: null, controlId: null }),
      task(5, "in_review", { ownerId: bob.membershipId, dueDate: new Date(TODAY) }),
      task(6, "done", { ownerId: alice.membershipId, dueDate: new Date("2027-03-01"), completedAt: new Date("2027-03-15T06:00:00Z") }),
      task(7, "done", { ownerId: bob.membershipId, dueDate: new Date("2027-03-20"), completedAt: new Date("2027-03-14T22:30:00Z") }), // 01:30 on the 15th in Riyadh
      task(8, "done", { ownerId: bob.membershipId, completedAt: new Date("2027-03-14T20:00:00Z") }), // 23:00 on the 14th
      task(9, "cancelled", { ownerId: alice.membershipId, dueDate: new Date("2027-02-01") }),
    ],
  });
});

afterAll(() => disconnectAll());

const value = (rows: RollupRow[], metric: string, dimension: string, id: string) =>
  rows.find((r) => r.metric === metric && r.dimension === dimension && r.dimensionId === id)?.value ?? 0;

describe("daily rollups", () => {
  it("match the raw tables", async () => {
    await rebuildRollup(tenantId, NOW);
    const stored = await o().dailyRollup.findMany({ where: { tenantId, day: new Date(TODAY) } });
    const rows: RollupRow[] = stored.map((r) => ({ metric: r.metric as RollupRow["metric"], dimension: r.dimension as RollupRow["dimension"], dimensionId: r.dimensionId, value: r.value }));

    const open = await o().$queryRaw<Array<{ owner: string | null; department: string | null; framework: string | null; overdue: boolean; n: bigint }>>`
      SELECT t.owner_id AS owner, m.department_id AS department, t.framework_id AS framework, (t.due_date < ${TODAY}::date) IS TRUE AS overdue, count(*) AS n
      FROM app.task t LEFT JOIN app.tenant_membership m ON m.id = t.owner_id
      WHERE t.tenant_id = ${tenantId}::uuid AND t.status IN ('backlog','todo','in_progress','blocked','in_review')
      GROUP BY 1, 2, 3, 4`;
    const sum = (filter: (r: (typeof open)[number]) => boolean) => open.filter(filter).reduce((a, r) => a + Number(r.n), 0);
    expect(value(rows, "tasks.open", "tenant", "-")).toBe(sum(() => true));
    expect(value(rows, "tasks.overdue", "tenant", "-")).toBe(sum((r) => r.overdue));
    expect(value(rows, "tasks.open", "framework", fx.frameworkId)).toBe(sum((r) => r.framework === fx.frameworkId));
    for (const person of [alice.membershipId, bob.membershipId]) {
      expect(value(rows, "tasks.open", "person", person)).toBe(sum((r) => r.owner === person));
      expect(value(rows, "tasks.overdue", "person", person)).toBe(sum((r) => r.owner === person && r.overdue));
    }
    for (const dept of [ops, risk]) {
      expect(value(rows, "tasks.open", "department", dept)).toBe(sum((r) => r.department === dept));
      expect(value(rows, "tasks.overdue", "department", dept)).toBe(sum((r) => r.department === dept && r.overdue));
    }
    const [done] = await o().$queryRaw<Array<{ n: bigint }>>`
      SELECT count(*) AS n FROM app.task
      WHERE tenant_id = ${tenantId}::uuid AND status = 'done' AND (completed_at AT TIME ZONE 'Asia/Riyadh')::date = ${TODAY}::date`;
    expect(value(rows, "tasks.done", "tenant", "-")).toBe(Number(done!.n));

    // The figures themselves, so a wrong raw query can't hide a wrong rollup.
    expect(value(rows, "tasks.open", "tenant", "-")).toBe(5);
    expect(value(rows, "tasks.overdue", "tenant", "-")).toBe(2);
    expect(value(rows, "tasks.open", "department", ops)).toBe(2);
    expect(value(rows, "tasks.overdue", "department", risk)).toBe(1);
    expect(value(rows, "tasks.done", "tenant", "-")).toBe(2);
    expect(value(rows, "incidents.open", "tenant", "-")).toBe(0);
  });

  it("are rebuilt in place, and stay inside their tenant", async () => {
    const before = await o().dailyRollup.count({ where: { tenantId } });
    await rebuildRollup(tenantId, NOW);
    expect(await o().dailyRollup.count({ where: { tenantId } })).toBe(before);
    const other = await testActor({ roles: ["cio"], name: "Other Tenant" });
    await rebuildRollup(other.ctx.tenantId, NOW);
    const otherRows = await o().dailyRollup.findMany({ where: { tenantId: other.ctx.tenantId, metric: "tasks.open", dimension: "tenant" } });
    expect(otherRows.map((r) => r.value)).toEqual([0]);
    expect(await o().dailyRollup.count({ where: { tenantId } })).toBe(before);
  });

  it("close each day with a framework maturity snapshot", async () => {
    expect(await snapshotMaturity(tenantId)).toBe(1);
    const rows = await o().maturitySnapshot.findMany({ where: { tenantId, source: "nightly" } });
    expect(rows.map((r) => [r.scope, r.scopeId, r.level, r.target])).toEqual([["framework", fx.frameworkId, 2, 3]]);
  });
});

describe("board dashboard", () => {
  it("reads today's rollups and live maturity", async () => {
    await expect(boardDashboard(reader.ctx, NOW)).rejects.toThrow(/permission/);
    const d = await boardDashboard(cio.ctx, NOW);
    expect(d.asOf).toBe(TODAY);
    expect(d.tasks).toMatchObject({ open: 5, overdue: 2, dueToDate: 3, doneOfDue: 1 });
    expect(d.tasks.trend.open.at(-1)).toEqual({ day: TODAY, value: 5 });
    expect(d.frameworks).toHaveLength(1);
    expect(d.frameworks[0]!.overall).toMatchObject({ level: 2, target: 3, assessed: 3, total: 4 });
    expect(d.frameworks[0]!.domains.map((x) => [x.code, x.aggregate.level])).toEqual([
      ["3.3", 2.5],
      ["3.4", 1],
    ]);
    expect(d.departments.map((x) => [x.name, x.aggregate.level, x.openTasks, x.overdueTasks])).toEqual([
      [{ ar: "العمليات", en: "Operations" }, 2.5, 2, 1],
      [{ ar: "المخاطر", en: "Risk" }, 1, 2, 1],
    ]);
    expect(d.people.map((p) => [p.name, p.openTasks])).toEqual([
      ["Alice Example", 2],
      ["Bob Example", 2],
    ]);
  });

  it("counts live when the worker hasn't written today's rows", async () => {
    const tomorrow = new Date("2027-03-16T09:00:00Z");
    const d = await boardDashboard(cio.ctx, tomorrow);
    expect(d.asOf).toBe("2027-03-16");
    expect(d.tasks.open).toBe(5);
    expect(d.tasks.trend.open.map((p) => p.day)).toEqual([TODAY, "2027-03-16"]);
  });
});

describe("report exports", () => {
  it("builds the SAMA report from live records and audits every export", async () => {
    const { model } = await reportModel(cio.ctx, { report: "sama", frameworkId: fx.frameworkId, format: "xlsx", lang: "ar" }, NOW);
    const controls = model.sections.find((s) => s.key === "controls")!.table!.rows;
    expect(controls.map((r) => [r.code, r.level, r.open, r.overdue])).toEqual([
      ["3.3.8", 2, 4, 2],
      ["3.3.9", 3, 0, 0],
      ["3.4.1", null, 0, 0],
      ["3.4.9", 1, 0, 0],
    ]);

    await expect(exportReport(reader.ctx, { report: "board", format: "xlsx", lang: "ar" }, NOW)).rejects.toThrow(/permission/);
    const file = await exportReport(cio.ctx, { report: "board", format: "xlsx", lang: "en" }, NOW);
    expect(file.fileName).toBe(`board-report-${TODAY}-en.xlsx`);
    const sheets = await readWorkbook(file.bytes);
    expect(Object.keys(sheets)).toContain("Departments");
    const log = await o().auditLog.findFirst({ where: { tenantId, action: "report.exported" }, orderBy: { id: "desc" } });
    expect(log).toMatchObject({ actorId: cio.userId, entityType: "report" });
    expect(log!.metadata).toMatchObject({ report: "board", format: "xlsx", lang: "en" });
  });
});
