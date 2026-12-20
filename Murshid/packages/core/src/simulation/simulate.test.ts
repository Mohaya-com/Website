import { describe, expect, it } from "vitest";
import { aggregate, evidenceBackedLevel, liveLevel } from "../assessment";
import { addMonthsToDate } from "./dates";
import { applySlip, finishedBy, milestoneImpact, projectCompletion, type SimControl, type SimTask } from "./simulate";

const L3 = ["k1", "k2", "k3", "k4"].map((id) => ({ id, level: 3 }));
const controls: SimControl[] = [
  { controlId: "a", code: "3.3.8", domainId: "d1", assessed: 2, target: 3, weight: 1, criteria: L3, met: ["k1", "k2"] },
  { controlId: "b", code: "3.3.9", domainId: "d1", assessed: 2, target: 3, weight: 1, criteria: L3, met: [] },
  { controlId: "c", code: "3.4.9", domainId: "d2", assessed: null, target: 3, weight: 2, criteria: L3, met: ["k1", "k2", "k3", "k4"] },
];

const task = (id: string, over: Partial<SimTask> = {}): SimTask => ({
  id,
  number: Number(id.replace(/\D/g, "")) || 1,
  controlId: null,
  criterionIds: [],
  status: "todo",
  startDate: null,
  dueDate: null,
  milestoneId: null,
  ...over,
});

describe("projectCompletion", () => {
  const options = { mode: "auto" as const, method: "mean" as const };

  it("equals the maturity engine run on the hypothetical state", () => {
    const completed = [task("t1", { controlId: "a", criterionIds: ["k3", "k4"] }), task("t2", { controlId: "b", criterionIds: ["k1"] })];
    const projection = projectCompletion(controls, completed, options);

    // The same state built by hand: approved evidence added for the completed tasks' criteria.
    const asOf = new Date("2026-12-20T00:00:00Z");
    const evidenceFor = (c: SimControl, extra: string[]) =>
      [...c.met, ...extra].map((criterionId) => ({ criterionId, status: "approved" as const, expiresAt: null }));
    const extra: Record<string, string[]> = { a: ["k3", "k4"], b: ["k1"] };
    const engine = controls.map((c) => liveLevel(c.assessed, evidenceBackedLevel(c.criteria, evidenceFor(c, extra[c.controlId] ?? []), asOf), "auto"));
    const expected = aggregate(controls.map((c, i) => ({ level: engine[i]!, target: c.target, weight: c.weight })), "mean");

    expect(projection.framework.after).toBe(expected.level);
    expect(projection.framework.atTargetAfter).toBe(expected.atTarget);
    expect(projection.controls).toEqual([{ id: "a", code: "3.3.8", target: 3, before: 2, after: 3 }]);
    // b gets one more criterion but still lacks three: no change, so it is not listed.
    expect(projection.domains).toEqual([{ id: "d1", before: 2, after: 2.5 }]);
  });

  it("leaves the state unchanged when no task names criteria, and honours confirm mode", () => {
    const none = projectCompletion(controls, [task("t1", { controlId: "b" })], options);
    expect(none.controls).toEqual([]);
    expect(none.framework.before).toBe(none.framework.after);
    const confirm = projectCompletion(controls, [task("t1", { controlId: "a", criterionIds: ["k3", "k4"] })], { mode: "confirm", method: "mean" });
    expect(confirm.controls).toEqual([]);
  });

  it("aggregates with the tenant's method", () => {
    const done = [task("t1", { controlId: "b", criterionIds: ["k1", "k2", "k3", "k4"] })];
    // Under "min", control a (still at 2) holds the framework at 2; under "mean" it rises.
    expect(projectCompletion(controls, done, { mode: "auto", method: "min" }).framework).toMatchObject({ before: 2, after: 2 });
    expect(projectCompletion(controls, done, { mode: "auto", method: "mean" }).framework).toMatchObject({ before: 2.3, after: 2.7 });
    const both = [...done, task("t2", { controlId: "a", criterionIds: ["k3", "k4"] })];
    expect(projectCompletion(controls, both, { mode: "auto", method: "min" }).framework).toMatchObject({ before: 2, after: 3 });
  });
});

describe("applySlip", () => {
  const tasks = [
    task("t1", { startDate: "2027-01-01", dueDate: "2027-01-31", milestoneId: "m1" }),
    task("t2", { startDate: "2027-02-01", dueDate: "2027-02-28", milestoneId: "m1" }),
    // t3 has two months of slack after t1.
    task("t3", { startDate: "2027-04-01", dueDate: "2027-04-30", milestoneId: "m2" }),
    task("t4", { startDate: "2027-03-01", dueDate: "2027-03-31", status: "done" }),
    task("t5", { startDate: "2027-03-01", dueDate: "2027-03-15", milestoneId: "m2" }),
  ];
  const edges = [
    { taskId: "t2", dependsOnId: "t1" },
    { taskId: "t3", dependsOnId: "t1" },
    { taskId: "t4", dependsOnId: "t1" },
    { taskId: "t5", dependsOnId: "t2" },
  ];

  it("delays the team's tasks and pushes dependents by the delay their slack cannot absorb", () => {
    const shifted = applySlip(tasks, edges, new Set(["t1"]), 2);
    expect(shifted.get("t1")).toMatchObject({ newDue: "2027-03-31", cause: "slipped" });
    // t2 started the day after t1: pushed by the full delay.
    expect(shifted.get("t2")).toMatchObject({ oldDue: "2027-02-28", newDue: "2027-04-28", cause: "dependency", shiftDays: 59 });
    // t3 starts 2027-04-01: slack runs to 2027-03-31, which t1's new due date just reaches.
    expect(shifted.has("t3")).toBe(false);
    // Done tasks never move; t5 follows t2.
    expect(shifted.has("t4")).toBe(false);
    expect(shifted.get("t5")).toMatchObject({ newDue: "2027-05-13", cause: "dependency", shiftDays: 59 });
  });

  it("moves overdue work from today, not from its past due date", () => {
    const shifted = applySlip(tasks, edges, new Set(["t1"]), 2, "2027-02-15");
    // t1 was due 2027-01-31: two months from today. t2 follows by what its slack can't absorb.
    expect(shifted.get("t1")).toMatchObject({ oldDue: "2027-01-31", newDue: "2027-04-15", shiftDays: 74 });
    expect(shifted.get("t2")).toMatchObject({ newDue: "2027-05-13", cause: "dependency", shiftDays: 74 });
    // A task not yet due moves from its own due date, as before.
    expect(applySlip(tasks, edges, new Set(["t1"]), 2, "2027-01-10").get("t1")).toMatchObject({ newDue: "2027-03-31" });
  });

  it("does nothing for zero months or an empty team", () => {
    expect(applySlip(tasks, edges, new Set(["t1"]), 0).size).toBe(0);
    expect(applySlip(tasks, edges, new Set(), 3).size).toBe(0);
  });

  it("finds milestones made late and tasks that finish by the deadline", () => {
    const shifted = applySlip(tasks, edges, new Set(["t1"]), 2);
    const impact = milestoneImpact(
      [
        { id: "m1", dueDate: "2027-03-01" },
        { id: "m2", dueDate: "2027-05-01" },
      ],
      tasks,
      shifted,
    );
    expect(impact).toEqual([
      { id: "m1", dueDate: "2027-03-01", before: "2027-02-28", after: "2027-04-28", newlyLate: true },
      { id: "m2", dueDate: "2027-05-01", before: "2027-04-30", after: "2027-05-13", newlyLate: true },
    ]);
    expect(finishedBy(tasks, "2027-04-30").map((t) => t.id)).toEqual(["t1", "t2", "t3", "t5"]);
    expect(finishedBy(tasks, "2027-04-30", shifted).map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });

  it("adds calendar months and clamps to the month's end", () => {
    expect(addMonthsToDate("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonthsToDate("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsToDate("2027-11-15", 3)).toBe("2028-02-15");
  });
});
