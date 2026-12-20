import { describe, expect, it } from "vitest";
import { levelOn, plannedCurve, planStatus } from "./planned";

const controls = [
  { controlId: "a", baseline: 1, target: 3 },
  { controlId: "b", baseline: 2, target: 3 },
  { controlId: "c", baseline: null, target: 3 },
];

describe("plannedCurve", () => {
  it("starts at the baseline and steps up at each milestone", () => {
    const curve = plannedCurve(
      controls,
      [
        { dueDate: "2027-06-30", targetLevels: { a: 3, b: 3, c: 3 } },
        { dueDate: "2027-02-28", targetLevels: { a: 2, c: 2 } },
      ],
      "2026-12-20",
      "mean",
    );
    expect(curve).toEqual([
      { date: "2026-12-20", level: 1.5 },
      { date: "2027-02-28", level: 2 },
      { date: "2027-06-30", level: 3 },
    ]);
  });

  it("never plans a control below where it started, and skips empty or past milestones", () => {
    const curve = plannedCurve(
      controls,
      [
        { dueDate: "2026-11-30", targetLevels: { a: 4 } },
        { dueDate: "2027-01-31", targetLevels: {} },
        { dueDate: "2027-03-31", targetLevels: { b: 1, unknown: 5 } },
      ],
      "2026-12-20",
      "min",
    );
    expect(curve).toEqual([
      { date: "2026-12-20", level: 1 },
      { date: "2027-03-31", level: 1 },
    ]);
  });
});

describe("levelOn", () => {
  const points = [
    { date: "2027-01-01", level: 1 },
    { date: "2027-01-11", level: 2 },
    { date: "2027-01-21", level: 2.5 },
  ];
  it("interpolates between points and is flat outside them", () => {
    expect(levelOn(points, "2026-12-01")).toBe(1);
    expect(levelOn(points, "2027-01-06")).toBe(1.5);
    expect(levelOn(points, "2027-01-11")).toBe(2);
    expect(levelOn(points, "2027-01-16")).toBe(2.25);
    expect(levelOn(points, "2027-02-01")).toBe(2.5);
    expect(levelOn([], "2027-01-01")).toBeNull();
  });
});

describe("planStatus", () => {
  it("allows a tenth of a level either way", () => {
    expect(planStatus(2, 1.85)).toBe("behind");
    expect(planStatus(2, 1.95)).toBe("on_track");
    expect(planStatus(2, 2.2)).toBe("ahead");
    expect(planStatus(null, 2)).toBe("unknown");
  });
});
