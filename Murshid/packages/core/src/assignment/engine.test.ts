import { describe, expect, it } from "vitest";
import {
  healthFlags,
  loadIndex,
  onLeave,
  rankCandidates,
  smoothedOnTime,
  suggestReviewers,
  type AssignmentPolicy,
  type CandidateFacts,
  type ReviewerFacts,
  type TaskNeeds,
} from "./engine";

const policy: AssignmentPolicy = {
  weights: { skill: 30, certification: 15, fit: 15, workload: 20, onTime: 15, continuity: 5 },
  capacityCap: 1.2,
  horizonWeeks: 4,
};
const today = "2027-01-10";

const needs: TaskNeeds = {
  requiredSkills: [{ key: "incident_management", level: 3 }],
  certifications: ["ITIL4"],
  departmentId: "ops",
  domainId: "d33",
  controlId: "c338",
  estimateHours: 16,
  reviewerId: "rev",
  startDate: "2027-01-12",
  dueDate: "2027-02-01",
};

function person(id: string, over: Partial<CandidateFacts> = {}): CandidateFacts {
  return {
    membershipId: id,
    name: id,
    canExecute: true,
    departmentId: "ops",
    domainIds: ["d33"],
    skills: { incident_management: 3 },
    certifications: ["ITIL4"],
    capacityHoursPerWeek: 40,
    openHours: 0,
    completed: 0,
    onTime: 0,
    knowsControl: false,
    availability: [],
    ...over,
  };
}

describe("hard filters", () => {
  it("excludes people who may not execute, the reviewer, people on leave and the over-booked", () => {
    const { ranked, excluded } = rankCandidates(
      needs,
      [
        person("ok"),
        person("noperm", { canExecute: false }),
        person("rev"),
        person("leave", { availability: [{ from: "2027-01-20", to: "2027-01-25", kind: "leave" }] }),
        // 180 h open + 16 h = 196 h of 160 h capacity: load 1.225 > 1.2.
        person("busy", { openHours: 180 }),
      ],
      policy,
      today,
    );
    expect(ranked.map((r) => r.membershipId)).toEqual(["ok"]);
    expect(Object.fromEntries(excluded.map((e) => [e.membershipId, e.reasons]))).toEqual({
      busy: ["over_capacity"],
      leave: ["on_leave"],
      noperm: ["no_permission"],
      rev: ["is_reviewer"],
    });
  });

  it("applies the capacity cap to the load after this task, inclusive", () => {
    // 176 + 16 = 192 = 1.2 × 160: exactly at the cap is allowed.
    const { ranked } = rankCandidates(needs, [person("edge", { openHours: 176 })], policy, today);
    expect(ranked[0]).toMatchObject({ membershipId: "edge", loadAfter: 1.2 });
    expect(ranked[0]!.breakdown.workload.value).toBe(0);
  });
});

describe("scoring", () => {
  it("weights each component and explains the points", () => {
    const [top] = rankCandidates(
      needs,
      [person("a", { knowsControl: true, completed: 6, onTime: 6, skills: { incident_management: 5 } })],
      policy,
      today,
    ).ranked;
    // skill 1 → 30, cert 1 → 15, fit 1 → 15, workload 1 − 0.1/1.2 → 18.3, on time (6 + 3.2)/10 → 13.8, continuity → 5.
    expect(top!.breakdown).toEqual({
      skill: { value: 1, points: 30 },
      certification: { value: 1, points: 15 },
      fit: { value: 1, points: 15 },
      workload: { value: 0.92, points: 18.3 },
      onTime: { value: 0.92, points: 13.8 },
      continuity: { value: 1, points: 5 },
    });
    expect(top!.score).toBe(97.1);
    expect(top!.reasons).toEqual(["skill:incident_management:5/3", "cert:ITIL4:yes", "fit:department", "fit:domain", "continuity:control"]);
  });

  it("gives partial credit for lower skill levels and missing certifications", () => {
    const [top] = rankCandidates(needs, [person("junior", { skills: { incident_management: 1 }, certifications: [], departmentId: "other" })], policy, today).ranked;
    expect(top!.breakdown.skill.value).toBe(0.33);
    expect(top!.breakdown.certification.value).toBe(0);
    expect(top!.breakdown.fit.value).toBe(0.5);
  });

  it("prefers a person with headroom over a busier equal", () => {
    const { ranked } = rankCandidates(needs, [person("busy", { openHours: 120 }), person("free")], policy, today);
    expect(ranked.map((r) => r.membershipId)).toEqual(["free", "busy"]);
  });

  it("smooths the on-time rate so one late task does not sink a newcomer", () => {
    expect(smoothedOnTime(0, 0)).toBe(0.8);
    expect(smoothedOnTime(1, 0)).toBeCloseTo(0.64);
    expect(smoothedOnTime(20, 20)).toBeCloseTo(0.967, 3);
  });

  it("breaks ties on load, then on-time record, then name", () => {
    const tied = rankCandidates(needs, [person("zaid"), person("adel")], policy, today).ranked;
    expect(tied.map((r) => r.membershipId)).toEqual(["adel", "zaid"]);
    const { ranked } = rankCandidates(
      { ...needs, requiredSkills: [], certifications: [] },
      // Same score; the second carries less load once workload is weighted to zero.
      [person("x", { openHours: 40 }), person("y", { openHours: 0 })],
      { ...policy, weights: { ...policy.weights, workload: 0 } },
      today,
    );
    expect(ranked.map((r) => r.membershipId)).toEqual(["y", "x"]);
  });

  it("is deterministic whatever the input order", () => {
    const people = [person("c", { openHours: 30 }), person("a", { completed: 3, onTime: 1 }), person("b", { knowsControl: true })];
    const one = rankCandidates(needs, people, policy, today).ranked.map((r) => r.membershipId);
    const two = rankCandidates(needs, [...people].reverse(), policy, today).ranked.map((r) => r.membershipId);
    expect(one).toEqual(two);
  });
});

describe("leave and load", () => {
  it("checks absences against the task's window", () => {
    const away = [{ from: "2027-01-01", to: "2027-01-05", kind: "leave" as const }];
    expect(onLeave(away, "2027-01-06", "2027-01-20", "2027-01-01")).toBe(false);
    expect(onLeave(away, "2027-01-04", "2027-01-20", "2027-01-01")).toBe(true);
    // A task without dates is checked against today.
    expect(onLeave(away, null, null, "2027-01-03")).toBe(true);
    expect(onLeave(away, null, null, "2027-01-06")).toBe(false);
  });

  it("measures load against the horizon's capacity", () => {
    expect(loadIndex(80, 40, 4)).toBe(0.5);
    expect(loadIndex(10, 0, 4)).toBe(2.5);
  });
});

describe("reviewer suggestions", () => {
  const reviewer = (id: string, over: Partial<ReviewerFacts> = {}): ReviewerFacts => ({
    membershipId: id,
    name: id,
    canReview: true,
    isDomainOwner: false,
    ownsControl: false,
    reviewLoad: 0,
    availability: [],
    ...over,
  });

  it("skips the owner, the control owner and people who may not review, and prefers domain owners", () => {
    const picks = suggestReviewers(
      [
        reviewer("owner"),
        reviewer("ctl", { ownsControl: true }),
        reviewer("noperm", { canReview: false }),
        reviewer("busy", { reviewLoad: 5 }),
        reviewer("idle"),
        reviewer("dom", { isDomainOwner: true, reviewLoad: 9 }),
      ],
      "owner",
      { start: null, due: null, today },
    );
    expect(picks.map((p) => p.membershipId)).toEqual(["dom", "idle", "busy"]);
  });
});

describe("team health", () => {
  const thresholds = { overloaded: 1, burnout: 1.2, burnoutWeeks: 3, overdueTasks: 3 };

  it("flags overload, sustained overload as burnout risk, and overdue work", () => {
    expect(healthFlags(1.05, 0, [0.9, 1.0, 1.05], thresholds)).toEqual(["overloaded"]);
    expect(healthFlags(1.3, 3, [1.25, 1.21, 1.3], thresholds)).toEqual(["overloaded", "burnout_risk", "overdue"]);
    // Two weeks above the line is not yet a pattern.
    expect(healthFlags(1.3, 0, [1.3, 1.3], thresholds)).toEqual(["overloaded"]);
    expect(healthFlags(0, 0, [0], thresholds)).toEqual(["idle"]);
    expect(healthFlags(0.5, 2, [0.5], thresholds)).toEqual([]);
  });
});
