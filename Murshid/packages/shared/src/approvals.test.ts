import { describe, expect, it } from "vitest";
import { approvalState, eligibleForStep, parseSteps } from "./approvals";
import { SYSTEM_ROLES } from "./permissions";
import type { Subject } from "./rbac";

const subject = (...roles: Array<keyof typeof SYSTEM_ROLES>): Subject => ({
  assignments: roles.map((r) => ({ roleKey: r, permissions: SYSTEM_ROLES[r].permissions, scopeType: "tenant", scopeId: null })),
});

const steps = parseSteps([
  { key: "review", name: { ar: "مراجعة", en: "Consultant review" }, roleKeys: ["external_consultant"], permission: "roadmap:manage" },
  { key: "approve", name: { ar: "اعتماد", en: "CIO approval" }, roleKeys: ["cio"], permission: "roadmap:approve" },
]);

describe("approval eligibility", () => {
  it("needs the step's role and permission", () => {
    expect(eligibleForStep(steps[0]!, subject("external_consultant"))).toBe(true);
    expect(eligibleForStep(steps[0]!, subject("cio"))).toBe(false);
    expect(eligibleForStep(steps[1]!, subject("cio"))).toBe(true);
    // CRO holds roadmap:approve but not the CIO role.
    expect(eligibleForStep(steps[1]!, subject("cro_cco"))).toBe(false);
  });

  it("accepts any holder of the permission when no role is named", () => {
    const [step] = parseSteps([{ key: "s", name: { ar: "", en: "S" }, permission: "roadmap:approve" }]);
    expect(eligibleForStep(step!, subject("cro_cco"))).toBe(true);
    expect(eligibleForStep(step!, subject("pmo"))).toBe(false);
  });

  it("rejects unknown permissions in a flow definition", () => {
    expect(() => parseSteps([{ key: "s", name: { ar: "", en: "S" }, permission: "nope:x" }])).toThrow();
  });
});

describe("approval state", () => {
  it("moves step by step and completes after the last", () => {
    expect(approvalState(steps, [])).toEqual({ status: "pending", currentStep: 0 });
    const reviewed = [{ stepIndex: 0, approverId: "c", verdict: "approve" as const }];
    expect(approvalState(steps, reviewed)).toEqual({ status: "pending", currentStep: 1 });
    expect(approvalState(steps, [...reviewed, { stepIndex: 1, approverId: "cio", verdict: "approve" }])).toEqual({
      status: "approved",
      currentStep: 1,
    });
  });

  it("rejects at the step where anyone rejects", () => {
    expect(approvalState(steps, [{ stepIndex: 0, approverId: "c", verdict: "reject" }])).toEqual({
      status: "rejected",
      currentStep: 0,
    });
  });

  it("needs distinct approvers in 'all' mode", () => {
    const committee = parseSteps([{ key: "board", name: { ar: "", en: "Board" }, permission: "roadmap:approve", mode: "all", required: 2 }]);
    const once = [{ stepIndex: 0, approverId: "a", verdict: "approve" as const }];
    expect(approvalState(committee, once).status).toBe("pending");
    expect(approvalState(committee, [...once, { stepIndex: 0, approverId: "a", verdict: "approve" }]).status).toBe("pending");
    expect(approvalState(committee, [...once, { stepIndex: 0, approverId: "b", verdict: "approve" }]).status).toBe("approved");
  });
});
