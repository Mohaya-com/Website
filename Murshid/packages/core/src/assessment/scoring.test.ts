import { describe, expect, it } from "vitest";
import {
  aggregate,
  cumulativeLevel,
  drift,
  evidenceBackedLevel,
  gapToTarget,
  liveLevel,
  type CriterionDef,
  type EvidenceRecord,
} from "./scoring";

const criteria: CriterionDef[] = [
  { id: "l1a", level: 1 },
  { id: "l2a", level: 2 },
  { id: "l2b", level: 2 },
  { id: "l3a", level: 3 },
];
const now = new Date("2026-12-19T00:00:00Z");
const ok = (criterionId: string, expiresAt: Date | null = null): EvidenceRecord => ({ criterionId, status: "approved", expiresAt });

describe("evidence-backed level", () => {
  it("is cumulative: level 3 can't be claimed while a level 2 criterion is missing", () => {
    expect(evidenceBackedLevel(criteria, [ok("l1a"), ok("l2a"), ok("l3a")], now)).toBe(1);
    expect(evidenceBackedLevel(criteria, [ok("l1a"), ok("l2a"), ok("l2b"), ok("l3a")], now)).toBe(3);
    expect(evidenceBackedLevel(criteria, [ok("l2a"), ok("l2b"), ok("l3a")], now)).toBe(0);
  });

  it("ignores evidence that isn't approved", () => {
    const pending: EvidenceRecord = { criterionId: "l1a", status: "submitted", expiresAt: null };
    expect(evidenceBackedLevel(criteria, [pending], now)).toBe(0);
  });

  it("drops when evidence expires", () => {
    const evidence = [ok("l1a"), ok("l2a"), ok("l2b", new Date("2026-12-31T00:00:00Z")), ok("l3a")];
    expect(evidenceBackedLevel(criteria, evidence, now)).toBe(3);
    expect(evidenceBackedLevel(criteria, evidence, new Date("2027-01-01T00:00:00Z"))).toBe(1);
  });

  it("skips levels that have no criteria (ITGF has generic level 3 criteria only)", () => {
    const l3only: CriterionDef[] = [
      { id: "formal", level: 3 },
      { id: "kpi", level: 3 },
    ];
    expect(cumulativeLevel(l3only, () => true)).toBe(3);
    expect(cumulativeLevel(l3only, (id) => id === "formal")).toBe(0);
    expect(cumulativeLevel([], () => true)).toBe(0);
  });
});

describe("live level and drift", () => {
  it("raises the assessed baseline with evidence in auto mode only", () => {
    expect(liveLevel(2, 3, "auto")).toBe(3);
    expect(liveLevel(2, 3, "confirm")).toBe(2);
    expect(liveLevel(null, 2, "auto")).toBe(2);
    expect(liveLevel(null, 0, "auto")).toBeNull();
  });

  it("never lowers the assessed level when evidence expires; that shows as drift", () => {
    expect(liveLevel(3, 1, "auto")).toBe(3);
    expect(drift(3, 1)).toBe("below");
    expect(drift(2, 3)).toBe("above");
    expect(drift(2, 2)).toBe("none");
    expect(drift(null, 2)).toBe("none");
  });
});

describe("aggregation", () => {
  const controls = [
    { level: 1, target: 3 },
    { level: 3, target: 3 },
    { level: 2, target: 3, weight: 3 },
    { level: null, target: 3 },
  ];

  it("defaults to the mean of assessed controls, to one decimal place", () => {
    expect(aggregate(controls)).toEqual({ level: 2, target: 3, atTarget: 0.25, assessed: 3, total: 4 });
    expect(aggregate([{ level: 1, target: 3 }, { level: 2, target: 3 }, { level: 2, target: 3 }]).level).toBe(1.7);
  });

  it("supports minimum and weighted aggregation", () => {
    expect(aggregate(controls, "min").level).toBe(1);
    // (1·1 + 3·1 + 2·3) / 5 = 2
    expect(aggregate(controls, "weighted").level).toBe(2);
    expect(aggregate([{ level: 1, target: 3, weight: 0 }, { level: 3, target: 3, weight: 1 }], "weighted").level).toBe(3);
  });

  it("counts unassessed controls as below target and handles empty input", () => {
    expect(aggregate([{ level: null, target: 3 }])).toEqual({ level: null, target: 3, atTarget: 0, assessed: 0, total: 1 });
    expect(aggregate([])).toEqual({ level: null, target: null, atTarget: null, assessed: 0, total: 0 });
  });

  it("computes the gap to target", () => {
    expect(gapToTarget(1, 3)).toBe(2);
    expect(gapToTarget(4, 3)).toBe(0);
    expect(gapToTarget(null, 3)).toBeNull();
  });
});
