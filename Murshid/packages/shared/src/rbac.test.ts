import { describe, expect, it } from "vitest";
import { PERMISSIONS, SYSTEM_ROLES, SYSTEM_ROLE_KEYS, isPermission } from "./permissions";
import { assertCan, can, canInSomeScope, ForbiddenError, scopesFor, type Assignment } from "./rbac";

const role = (
  key: keyof typeof SYSTEM_ROLES,
  scopeType: Assignment["scopeType"] = "tenant",
  scopeId: string | null = null,
): Assignment => ({
  roleKey: key,
  permissions: SYSTEM_ROLES[key].permissions,
  scopeType,
  scopeId,
});

describe("permission catalogue", () => {
  it("has no duplicates and uses resource:action form", () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
    for (const p of PERMISSIONS) expect(p).toMatch(/^[a-z.]+:[a-z_]+$/);
  });

  it("defines every system role from the brief, each with only catalogue permissions", () => {
    expect(SYSTEM_ROLE_KEYS).toHaveLength(15);
    for (const key of SYSTEM_ROLE_KEYS) {
      const def = SYSTEM_ROLES[key];
      expect(def.key).toBe(key);
      expect(def.name.ar).not.toBe("");
      expect(def.name.en).not.toBe("");
      expect(def.permissions.length).toBeGreaterThan(0);
      for (const p of def.permissions) expect(isPermission(p)).toBe(true);
    }
  });

  it("keeps the internal auditor read-only apart from evidence testing, audit export and their own service requests", () => {
    // Raising a request in the self-service portal (a laptop, an account) changes no record under audit.
    const writes = SYSTEM_ROLES.internal_auditor.permissions.filter((p) => !p.endsWith(":read"));
    expect(writes.sort()).toEqual(["audit:export", "evidence:test", "itsm.request:submit"]);
  });

  it("lets every internal role use the self-service portal, but not external consultants", () => {
    for (const [key, def] of Object.entries(SYSTEM_ROLES)) {
      if (key === "external_consultant") expect(def.permissions).not.toContain("itsm.request:submit");
      else expect(def.permissions, key).toContain("itsm.request:submit");
    }
  });

  it("gives approval rights only to the roles the brief names", () => {
    const holders = (p: (typeof PERMISSIONS)[number]) =>
      SYSTEM_ROLE_KEYS.filter((k) => SYSTEM_ROLES[k].permissions.includes(p));
    expect(holders("roadmap:approve").sort()).toEqual(["cio", "cro_cco"]);
    expect(holders("evidence:approve").sort()).toEqual(["domain_owner", "reviewer"]);
    expect(holders("task:assign_override").sort()).toEqual(["cio", "pmo"]);
    expect(holders("sod:override")).toEqual([]);
  });

  it("does not let the external consultant approve anything by default", () => {
    expect(SYSTEM_ROLES.external_consultant.permissions.some((p) => p.endsWith(":approve"))).toBe(false);
  });
});

describe("can()", () => {
  const frameworkA = "fw-a";
  const domain33 = "dom-3.3";
  const domain34 = "dom-3.4";

  it("grants tenant-wide assignments everywhere", () => {
    const s = { assignments: [role("pmo")] };
    expect(can(s, "task:assign")).toBe(true);
    expect(can(s, "task:assign", { domainId: domain33 })).toBe(true);
  });

  it("denies permissions the role does not hold", () => {
    expect(can({ assignments: [role("task_executor")] }, "task:assign")).toBe(false);
  });

  it("limits a domain-scoped assignment to resources in that domain", () => {
    const s = { assignments: [role("domain_owner", "domain", domain33)] };
    expect(can(s, "evidence:approve", { domainId: domain33 })).toBe(true);
    expect(can(s, "evidence:approve", { domainId: domain34 })).toBe(false);
  });

  it("never lets a scoped grant pass a check without a resource", () => {
    const s = { assignments: [role("domain_owner", "domain", domain33)] };
    expect(can(s, "evidence:approve")).toBe(false);
    expect(canInSomeScope(s, "evidence:approve")).toBe(true);
  });

  it("matches framework, department and group scopes", () => {
    const s = {
      assignments: [
        role("control_owner", "framework", frameworkA),
        role("reviewer", "department", "dept-it"),
        role("cab_member", "group", "cab-main"),
      ],
    };
    expect(can(s, "evidence:submit", { frameworkId: frameworkA })).toBe(true);
    expect(can(s, "evidence:submit", { frameworkId: "fw-b" })).toBe(false);
    expect(can(s, "evidence:approve", { departmentId: "dept-it" })).toBe(true);
    expect(can(s, "evidence:approve", { departmentId: "dept-risk" })).toBe(false);
    expect(can(s, "itsm.change:approve", { groupIds: ["cab-main", "other"] })).toBe(true);
    expect(can(s, "itsm.change:approve", { groupIds: ["other"] })).toBe(false);
  });

  it("ignores a scoped assignment that has no scope id", () => {
    expect(
      can({ assignments: [role("domain_owner", "domain", null)] }, "evidence:approve", {
        domainId: domain33,
      }),
    ).toBe(false);
  });

  it("combines several assignments", () => {
    const s = { assignments: [role("task_executor"), role("domain_owner", "domain", domain34)] };
    expect(can(s, "task:execute")).toBe(true);
    expect(can(s, "task:assign", { domainId: domain34 })).toBe(true);
    expect(can(s, "task:assign", { domainId: domain33 })).toBe(false);
  });

  it("reports the scopes of a permission for query filtering", () => {
    const s = {
      assignments: [
        role("domain_owner", "domain", domain33),
        role("domain_owner", "domain", domain34),
        role("domain_owner", "domain", domain33),
      ],
    };
    expect(scopesFor(s, "evidence:approve")).toEqual({
      tenantWide: false,
      frameworkIds: [],
      domainIds: [domain33, domain34],
      departmentIds: [],
      groupIds: [],
    });
    expect(scopesFor({ assignments: [role("pmo")] }, "task:assign").tenantWide).toBe(true);
  });

  it("assertCan throws a ForbiddenError naming the permission", () => {
    expect(() => assertCan({ assignments: [] }, "audit:read")).toThrow(ForbiddenError);
    try {
      assertCan({ assignments: [] }, "audit:read");
    } catch (e) {
      expect((e as ForbiddenError).permission).toBe("audit:read");
    }
  });
});
