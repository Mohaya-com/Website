import { describe, expect, it } from "vitest";
import {
  dependencyOrder,
  draftProblems,
  effortDays,
  monthEnd,
  monthsBetween,
  monthStart,
  quadrants,
  quickWinImpact,
  quickWinScore,
  uncoveredControls,
  type DraftShape,
} from "./rank";

describe("quick-win scoring", () => {
  it("gains at most one level per control, never past target", () => {
    expect(quickWinImpact([{ current: 2, target: 3 }])).toBe(1);
    expect(quickWinImpact([{ current: 1, target: 3 }])).toBe(1);
    expect(quickWinImpact([{ current: 3, target: 3 }])).toBe(0);
    expect(quickWinImpact([{ current: 4, target: 3 }])).toBe(0);
    expect(quickWinImpact([{ current: null, target: 3 }, { current: 2, target: 3 }])).toBe(2);
  });

  it("maps the AI effort scale to person-days and scores impact per day", () => {
    expect([1, 2, 3, 4, 5].map(effortDays)).toEqual([2, 5, 10, 20, 40]);
    expect(effortDays(9)).toBe(40);
    expect(effortDays(0)).toBe(2);
    expect(quickWinScore(2, 5)).toBe(0.4);
    expect(quickWinScore(1, 0)).toBe(0);
  });

  it("splits a 2×2 at the medians", () => {
    const placed = quadrants([
      { id: "a", impact: 3, effort: 2 },
      { id: "b", impact: 3, effort: 40 },
      { id: "c", impact: 1, effort: 2 },
      { id: "d", impact: 1, effort: 40 },
    ]);
    expect(Object.fromEntries(placed.map((p) => [p.id, p.quadrant]))).toEqual({
      a: "quick_win",
      b: "major_project",
      c: "fill_in",
      d: "thankless",
    });
    expect(quadrants([{ impact: 1, effort: 5 }])[0]!.quadrant).toBe("quick_win");
  });
});

describe("dependency order", () => {
  it("puts dependencies first and detects cycles", () => {
    const order = dependencyOrder([
      { key: "c", dependsOn: ["b"] },
      { key: "a", dependsOn: [] },
      { key: "b", dependsOn: ["a"] },
    ]);
    expect(order).toEqual(["a", "b", "c"]);
    expect(dependencyOrder([{ key: "a", dependsOn: ["b"] }, { key: "b", dependsOn: ["a"] }])).toBeNull();
    // A self-reference is ignored rather than treated as a cycle.
    expect(dependencyOrder([{ key: "a", dependsOn: ["a"] }])).toEqual(["a"]);
  });
});

describe("roadmap dates", () => {
  const start = new Date("2027-01-01T00:00:00Z");
  it("counts months and computes month boundaries", () => {
    expect(monthsBetween(start, new Date("2027-12-31T00:00:00Z"))).toBe(12);
    expect(monthsBetween(start, new Date("2027-01-15T00:00:00Z"))).toBe(1);
    expect(monthsBetween(new Date("2027-01-15T00:00:00Z"), new Date("2027-03-14T00:00:00Z"))).toBe(2);
    expect(monthStart(start, 4).toISOString().slice(0, 10)).toBe("2027-04-01");
    expect(monthEnd(start, 4).toISOString().slice(0, 10)).toBe("2027-04-30");
    expect(monthEnd(start, 12).toISOString().slice(0, 10)).toBe("2027-12-31");
  });
});

describe("draft checks", () => {
  const known = new Set(["3.3.8", "3.4.1"]);
  const good: DraftShape = {
    phases: [
      {
        startMonth: 1,
        endMonth: 4,
        milestones: [{ month: 4, targetLevels: [{ controlCode: "3.3.8" }] }],
        items: [
          { key: "f1", controlCodes: ["3.3.8"], dependsOn: [] },
          { key: "f2", controlCodes: ["3.4.1"], dependsOn: ["f1"] },
        ],
      },
    ],
    quickWins: [{ controlCodes: ["3.4.1"] }],
  };

  it("accepts a consistent draft", () => {
    expect(draftProblems(good, known, 12)).toEqual([]);
  });

  it("reports unknown codes, dangling or cyclic dependencies and months out of range", () => {
    const bad: DraftShape = {
      phases: [
        {
          startMonth: 5,
          endMonth: 14,
          milestones: [{ month: 2, targetLevels: [{ controlCode: "9.9.9" }] }],
          items: [
            { key: "a", controlCodes: ["3.3.8"], dependsOn: ["b"] },
            { key: "b", controlCodes: ["3.3.8"], dependsOn: ["a", "zz"] },
          ],
        },
      ],
      quickWins: [{ controlCodes: ["1.1.1"] }],
    };
    const problems = draftProblems(bad, known, 12).join("\n");
    expect(problems).toContain("Unknown control codes: 9.9.9, 1.1.1");
    expect(problems).toContain("unknown keys: zz");
    expect(problems).toContain("cycle");
    expect(problems).toContain("ends after month 12");
    expect(problems).toContain("outside the phase");
  });

  it("lists controls below target that no item covers", () => {
    const controls = [
      { code: "3.3.8", current: 1, target: 3 },
      { code: "3.4.1", current: 3, target: 3 },
      { code: "3.4.9", current: null, target: 3 },
    ];
    expect(uncoveredControls(controls, new Set(["3.3.8"])).map((c) => c.code)).toEqual(["3.4.9"]);
  });
});
