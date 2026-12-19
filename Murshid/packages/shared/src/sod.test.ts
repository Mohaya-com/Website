import { describe, expect, it } from "vitest";
import { SYSTEM_ROLES } from "./permissions";
import type { Subject } from "./rbac";
import {
  assertSod,
  evaluateSod,
  RELAXABLE_SOD_RULES,
  SOD_RULE_IDS,
  SOD_RULES,
  SodViolationError,
} from "./sod";
import { parseTenantSettings } from "./tenant";

const withOverride: Subject = {
  assignments: [{ roleKey: "custom", permissions: ["sod:override"], scopeType: "tenant", scopeId: null }],
};
const scopedOverride: Subject = {
  assignments: [{ roleKey: "custom", permissions: ["sod:override"], scopeType: "domain", scopeId: "d1" }],
};
const noOverride: Subject = {
  assignments: [
    { roleKey: "pmo", permissions: SYSTEM_ROLES.pmo.permissions, scopeType: "tenant", scopeId: null },
  ],
};
const reason = "Only certified reviewer on leave; CRO approved in writing";

describe("segregation of duties", () => {
  it("has bilingual messages for every rule", () => {
    for (const id of SOD_RULE_IDS) {
      expect(SOD_RULES[id].message.ar.length).toBeGreaterThan(0);
      expect(SOD_RULES[id].message.en.length).toBeGreaterThan(0);
    }
  });

  it("allows actions when the actor holds no conflicting duty", () => {
    expect(evaluateSod({ rule: "task_owner_reviewer", actorId: "m2", conflictingIds: ["m1"] })).toEqual({
      allowed: true,
      overridden: false,
      rule: "task_owner_reviewer",
    });
  });

  it("ignores missing parties", () => {
    expect(
      evaluateSod({ rule: "evidence_submitter_approver", actorId: "m1", conflictingIds: [null, undefined] })
        .allowed,
    ).toBe(true);
  });

  it.each([
    ["task_owner_reviewer"],
    ["control_owner_evidence_review"],
    ["evidence_submitter_approver"],
    ["change_requester_approver"],
    ["change_implementer_pir"],
    ["assessor_control_owner"],
  ] as const)("blocks %s when the actor holds the conflicting duty", (rule) => {
    const decision = evaluateSod({ rule, actorId: "m1", conflictingIds: ["m9", "m1"] });
    expect(decision).toEqual({ allowed: false, rule, code: "conflict" });
  });

  it("never lets non-overridable rules be overridden, even with sod:override", () => {
    for (const rule of SOD_RULE_IDS.filter((r) => !SOD_RULES[r].overridable)) {
      const decision = evaluateSod(
        { rule, actorId: "m1", conflictingIds: ["m1"] },
        { subject: withOverride, overrideReason: reason },
      );
      expect(decision).toEqual({ allowed: false, rule, code: "override_not_allowed" });
    }
  });

  it("overrides an overridable rule only with a tenant-wide sod:override and a real reason", () => {
    const check = { rule: "control_owner_evidence_review", actorId: "m1", conflictingIds: ["m1"] } as const;
    expect(evaluateSod(check, { subject: noOverride, overrideReason: reason })).toMatchObject({
      allowed: false,
      code: "override_forbidden",
    });
    expect(evaluateSod(check, { subject: scopedOverride, overrideReason: reason })).toMatchObject({
      allowed: false,
      code: "override_forbidden",
    });
    expect(evaluateSod(check, { subject: withOverride, overrideReason: "ok" })).toMatchObject({
      allowed: false,
      code: "reason_required",
    });
    expect(evaluateSod(check, { subject: withOverride, overrideReason: "   " })).toMatchObject({
      allowed: false,
      code: "conflict",
    });
    expect(evaluateSod(check, { subject: withOverride, overrideReason: `  ${reason}  ` })).toEqual({
      allowed: true,
      overridden: true,
      rule: "control_owner_evidence_review",
      reason,
    });
  });

  it("gives no system role sod:override by default", () => {
    for (const role of Object.values(SYSTEM_ROLES)) expect(role.permissions).not.toContain("sod:override");
  });

  it("lets a tenant relax only relaxable rules", () => {
    expect(RELAXABLE_SOD_RULES).toEqual(["assessor_control_owner", "approval_repeat_approver"]);
    const policy = { relaxed: ["assessor_control_owner", "task_owner_reviewer"] as const };
    expect(
      evaluateSod({ rule: "assessor_control_owner", actorId: "m1", conflictingIds: ["m1"] }, { policy })
        .allowed,
    ).toBe(true);
    expect(
      evaluateSod({ rule: "task_owner_reviewer", actorId: "m1", conflictingIds: ["m1"] }, { policy }).allowed,
    ).toBe(false);
  });

  it("drops non-relaxable rules from tenant settings", () => {
    expect(parseTenantSettings({ sod: { relaxed: ["assessor_control_owner"] } }).sod.relaxed).toEqual([
      "assessor_control_owner",
    ]);
    // An invalid entry makes the whole settings object fall back to defaults.
    expect(parseTenantSettings({ sod: { relaxed: ["task_owner_reviewer"] } }).sod.relaxed).toEqual([]);
  });

  it("throws a typed error with the localized message", () => {
    expect(() =>
      assertSod({ rule: "change_requester_approver", actorId: "m1", conflictingIds: ["m1"] }),
    ).toThrow(SodViolationError);
    try {
      assertSod({ rule: "change_requester_approver", actorId: "m1", conflictingIds: ["m1"] });
    } catch (e) {
      expect((e as SodViolationError).localized.ar).toContain("التغيير");
      expect((e as SodViolationError).code).toBe("conflict");
    }
  });
});
