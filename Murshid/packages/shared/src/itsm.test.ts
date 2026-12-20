import { describe, expect, it } from "vitest";
import {
  cabApprovalsNeeded,
  cabOutcome,
  CatalogFormSchema,
  changeTransition,
  DEFAULT_PRIORITY_MATRIX,
  freezeApplies,
  incidentTransition,
  itsmRef,
  needsSecurityReview,
  nextChangeStatuses,
  nextIncidentStatuses,
  parseItsmRef,
  patchCoverage,
  priorityFor,
  PriorityMatrixSchema,
  problemTransition,
  requestTransition,
  RISK_MAX_SCORE,
  scoreRisk,
  validateAnswers,
  type CatalogField,
} from "./itsm";

describe("references", () => {
  it("formats and parses", () => {
    expect(itsmRef("incident", 42)).toBe("INC-0042");
    expect(itsmRef("change", 12345)).toBe("CHG-12345");
    expect(parseItsmRef("inc-42")).toEqual({ kind: "incident", number: 42 });
    expect(parseItsmRef("KE-0007")).toEqual({ kind: "known_error", number: 7 });
    expect(parseItsmRef("T-0031")).toBeNull();
  });
});

describe("priority matrix", () => {
  it("maps impact × urgency to priority", () => {
    expect(priorityFor(1, 1)).toBe(1);
    expect(priorityFor(1, 3)).toBe(3);
    expect(priorityFor(2, 2)).toBe(3);
    expect(priorityFor(3, 3)).toBe(4);
  });

  it("uses the tenant's matrix", () => {
    const strict = [
      [1, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
    ];
    expect(priorityFor(1, 2, strict)).toBe(1);
  });

  it("rejects values outside 1–3 and matrices of the wrong shape", () => {
    expect(() => priorityFor(0, 1)).toThrow(RangeError);
    expect(PriorityMatrixSchema.safeParse(DEFAULT_PRIORITY_MATRIX).success).toBe(true);
    expect(PriorityMatrixSchema.safeParse([[1, 2]]).success).toBe(false);
    expect(PriorityMatrixSchema.safeParse([[2, 2, 3], [2, 3, 4], [3, 4, 4]]).success).toBe(false);
  });
});

describe("incident state machine", () => {
  it("needs an assignee to start work and a resolution to resolve", () => {
    expect(incidentTransition("new", "in_progress")).toEqual({ assignee: true });
    expect(incidentTransition("in_progress", "resolved")).toEqual({ resolution: true });
  });

  it("closes major incidents only with a post-incident report", () => {
    expect(incidentTransition("resolved", "closed")).toEqual({ pirIfMajor: true });
  });

  it("asks for a reason to hold, cancel or reopen", () => {
    expect(incidentTransition("assigned", "on_hold")?.reason).toBe(true);
    expect(incidentTransition("new", "cancelled")?.reason).toBe(true);
    expect(incidentTransition("resolved", "in_progress")?.reason).toBe(true);
  });

  it("has no way out of closed or cancelled", () => {
    expect(nextIncidentStatuses("closed")).toEqual([]);
    expect(nextIncidentStatuses("cancelled")).toEqual([]);
    expect(incidentTransition("closed", "in_progress")).toBeNull();
  });
});

describe("problem state machine", () => {
  it("requires a workaround for a known error and a root cause to resolve", () => {
    expect(problemTransition("investigating", "known_error")).toEqual({ workaround: true });
    expect(problemTransition("known_error", "resolved")).toEqual({ rootCause: true });
    expect(problemTransition("new", "resolved")).toBeNull();
  });
});

describe("change state machines", () => {
  it("sends standard changes straight to the schedule", () => {
    expect(nextChangeStatuses("standard", "draft").sort()).toEqual(["cancelled", "scheduled"]);
    expect(changeTransition("standard", "draft", "submitted")).toBeNull();
  });

  it("takes normal changes through assessment and CAB", () => {
    expect(changeTransition("normal", "draft", "scheduled")).toBeNull();
    expect(changeTransition("normal", "assessment", "cab_review")).toEqual({ manager: true, securityReview: true });
    expect(changeTransition("normal", "cab_review", "approved")).toEqual({ cabApproval: true });
    expect(changeTransition("normal", "approved", "implementing")).toBeNull();
  });

  it("lets approved emergency changes go straight to implementation, reviewed afterwards", () => {
    expect(changeTransition("emergency", "approved", "implementing")).toEqual({});
    expect(changeTransition("emergency", "review", "closed")).toEqual({ manager: true, pir: true });
  });

  it("closes only with a post-implementation review", () => {
    for (const type of ["standard", "normal", "emergency"] as const) {
      expect(changeTransition(type, "review", "closed")?.pir).toBe(true);
    }
  });
});

describe("risk questionnaire", () => {
  it("scores answers and reports what is missing", () => {
    const r = scoreRisk({ scope: "single_ci", outage: "none" });
    expect(r.score).toBe(0);
    expect(r.level).toBe("low");
    expect(r.missing).toEqual(["complexity", "testing", "rollback", "experience", "security"]);
  });

  it("maps totals to levels", () => {
    const base = { scope: "single_ci", outage: "none", complexity: "routine", testing: "tested_like_production", rollback: "tested", experience: "done_before", security: "none" } as const;
    expect(scoreRisk(base).level).toBe("low");
    expect(scoreRisk({ ...base, testing: "partly_tested", complexity: "moderate", experience: "first_time" }).level).toBe("medium");
    expect(scoreRisk({ ...base, scope: "critical_service", outage: "customer_facing", testing: "untested" }).level).toBe("high");
    expect(scoreRisk({ scope: "critical_service", outage: "customer_facing", complexity: "complex", testing: "untested", rollback: "none", experience: "first_time", security: "security_controls" })).toEqual({ score: RISK_MAX_SCORE, level: "critical", missing: [] });
  });

  it("ignores answers that are not on the questionnaire", () => {
    expect(scoreRisk({ scope: "everything" as never }).missing).toContain("scope");
  });

  it("requires a security review for medium risk or a security-relevant CI", () => {
    expect(needsSecurityReview("low", false)).toBe(false);
    expect(needsSecurityReview("low", true)).toBe(true);
    expect(needsSecurityReview("medium", false)).toBe(true);
  });
});

describe("CAB decisions", () => {
  it("needs one ECAB approval, two CAB approvals, three for critical risk", () => {
    expect(cabApprovalsNeeded("emergency", "critical")).toBe(1);
    expect(cabApprovalsNeeded("normal", "high")).toBe(2);
    expect(cabApprovalsNeeded("normal", "critical")).toBe(3);
  });

  it("counts distinct approvers, ignores abstentions, and rejects on any rejection", () => {
    expect(cabOutcome("normal", "medium", [{ approverId: "a", decision: "approve" }, { approverId: "b", decision: "abstain" }])).toBe("pending");
    expect(cabOutcome("normal", "medium", [{ approverId: "a", decision: "approve" }, { approverId: "a", decision: "approve" }])).toBe("pending");
    expect(cabOutcome("normal", "medium", [{ approverId: "a", decision: "approve" }, { approverId: "b", decision: "approve" }])).toBe("approved");
    expect(cabOutcome("normal", "low", [{ approverId: "a", decision: "approve" }, { approverId: "b", decision: "reject" }])).toBe("rejected");
    expect(cabOutcome("emergency", "high", [{ approverId: "a", decision: "approve" }])).toBe("approved");
  });
});

describe("freeze windows", () => {
  const freeze = {
    start: new Date("2027-03-20T00:00:00Z"),
    end: new Date("2027-04-05T00:00:00Z"),
    ciClasses: ["application"],
    serviceIds: [],
    allowEmergency: true,
  };
  const change = { start: new Date("2027-03-25T20:00:00Z"), end: new Date("2027-03-25T22:00:00Z"), type: "normal" as const, ciClasses: ["application"], serviceIds: ["svc"] };

  it("blocks overlapping changes on the frozen classes", () => {
    expect(freezeApplies(freeze, change)).toBe(true);
    expect(freezeApplies(freeze, { ...change, ciClasses: ["network_device"] })).toBe(false);
    expect(freezeApplies(freeze, { ...change, start: new Date("2027-04-06T00:00:00Z"), end: new Date("2027-04-06T02:00:00Z") })).toBe(false);
  });

  it("lets emergency changes through when the freeze allows it", () => {
    expect(freezeApplies(freeze, { ...change, type: "emergency" })).toBe(false);
    expect(freezeApplies({ ...freeze, allowEmergency: false }, { ...change, type: "emergency" })).toBe(true);
  });
});

describe("request state machine", () => {
  it("leaves approval outcomes to the approvals module", () => {
    expect(requestTransition("pending_approval", "approved")).toBeNull();
    expect(requestTransition("approved", "in_fulfilment")).toEqual({ assignee: true });
  });
});

describe("catalog forms", () => {
  const form: CatalogField[] = [
    { key: "system", type: "select", label: { ar: "النظام", en: "System" }, required: true, options: [{ value: "t24", label: { ar: "T24", en: "T24" } }] },
    { key: "reason", type: "textarea", label: { ar: "السبب", en: "Reason" }, required: true, maxLength: 20 },
    { key: "until", type: "date", label: { ar: "حتى", en: "Until" }, required: false },
    { key: "count", type: "number", label: { ar: "العدد", en: "Count" }, required: false, min: 1, max: 5 },
    { key: "urgent", type: "checkbox", label: { ar: "عاجل", en: "Urgent" }, required: false },
  ];

  it("accepts and cleans valid answers", () => {
    expect(validateAnswers(form, { system: "t24", reason: "  audit  ", count: "2", urgent: "on" })).toEqual({
      ok: true,
      answers: { system: "t24", reason: "audit", count: 2, urgent: true },
    });
  });

  it("reports each field's problem", () => {
    const r = validateAnswers(form, { system: "sap", reason: "x".repeat(21), until: "31/12/2027", count: 9, extra: 1 });
    expect(r).toEqual({
      ok: false,
      errors: { system: "not_an_option", reason: "too_long", until: "not_a_date", count: "too_large", extra: "unknown_field" },
    });
    expect(validateAnswers(form, {})).toMatchObject({ ok: false, errors: { system: "required", reason: "required" } });
  });

  it("validates form definitions", () => {
    expect(CatalogFormSchema.safeParse(form).success).toBe(true);
    expect(CatalogFormSchema.safeParse([form[0], form[0]]).success).toBe(false);
    expect(CatalogFormSchema.safeParse([{ ...form[0], options: [] }]).success).toBe(false);
  });
});

describe("patch coverage", () => {
  it("leaves not-applicable CIs out of scope", () => {
    expect(patchCoverage(["deployed", "deployed", "pending", "not_applicable"])).toEqual({ deployed: 2, inScope: 3, share: 2 / 3 });
    expect(patchCoverage(["not_applicable"]).share).toBeNull();
  });
});
