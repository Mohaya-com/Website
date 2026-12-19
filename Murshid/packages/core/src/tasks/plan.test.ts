import { describe, expect, it } from "vitest";
import { calendarSpan, planTasks, requiredEvidenceFor, type PlanItem } from "./plan";

const t = (en: string) => ({ ar: en, en });
const criteria = [
  { id: "c3a", level: 3 },
  { id: "c2", level: 2 },
  { id: "c3b", level: 3 },
  { id: "c4", level: 4 },
  { id: "c3c", level: 3 },
];

describe("required evidence", () => {
  it("shares the criteria up to the target level among the evidence items in turn", () => {
    const items = requiredEvidenceFor([t("Policy"), t("Records")], criteria, 3);
    expect(items.map((i) => i.key)).toEqual(["e1", "e2"]);
    expect(items[0]!.criterionIds).toEqual(["c2", "c3b"]);
    expect(items[1]!.criterionIds).toEqual(["c3a", "c3c"]);
    // Every criterion up to the target level is covered exactly once; level 4 is not required.
    expect(items.flatMap((i) => i.criterionIds).sort()).toEqual(["c2", "c3a", "c3b", "c3c"]);
  });

  it("asks for generic evidence when the roadmap item lists none", () => {
    const [only, ...rest] = requiredEvidenceFor([], criteria, 2);
    expect(rest).toEqual([]);
    expect(only!.title.en).toBe("Evidence that the control operates");
    expect(only!.criterionIds).toEqual(["c2"]);
  });

  it("leaves extra evidence items without criteria", () => {
    const items = requiredEvidenceFor([t("A"), t("B"), t("C")], [{ id: "x", level: 1 }], 1);
    expect(items.map((i) => i.criterionIds)).toEqual([["x"], [], []]);
  });
});

describe("planning tasks from a roadmap", () => {
  const base = {
    description: null,
    targetLevel: 3,
    requiredEvidence: [t("Policy")],
    milestoneId: "m1",
    phaseStart: new Date("2027-01-01"),
  };
  const items: PlanItem[] = [
    { ...base, id: "a", title: t("Policy"), controlIds: ["x", "y"], effortDays: 10, dependsOnIds: [], dueDate: new Date("2027-03-01"), phaseIndex: 0 },
    { ...base, id: "b", title: t("Operate"), controlIds: ["x"], effortDays: 5, dependsOnIds: ["a", "gone"], dueDate: new Date("2027-01-05"), phaseIndex: 1 },
  ];

  it("creates one task per item and control, splitting the effort", () => {
    const plan = planTasks(items, () => criteria);
    expect(plan.map((p) => p.key)).toEqual(["a:x", "a:y", "b:x"]);
    expect(plan[0]!.estimateHours).toBe(40);
    expect(plan[2]!.estimateHours).toBe(40);
    expect(plan.map((p) => p.priority)).toEqual(["high", "high", "medium"]);
  });

  it("carries item dependencies over to every task of the prerequisite item", () => {
    const plan = planTasks(items, () => criteria);
    expect(plan[2]!.dependsOnKeys).toEqual(["a:x", "a:y"]);
    expect(plan[0]!.dependsOnKeys).toEqual([]);
  });

  it("starts tasks early enough for their effort, but not before the phase", () => {
    const plan = planTasks(items, () => criteria);
    expect(calendarSpan(10)).toBe(14);
    expect(plan[0]!.startDate.toISOString().slice(0, 10)).toBe("2027-02-15");
    expect(plan[2]!.startDate.toISOString().slice(0, 10)).toBe("2027-01-01");
  });
});
