import { describe, expect, it } from "vitest";
import { emailInDomains, rolesFromGroups } from "./sso-mapping";

const map = {
  "grp-it-admins": "tenant_admin",
  "grp-cab": "cab_member",
  "grp-sd": "service_desk_agent",
  "42": "reviewer",
};

describe("SSO group-to-role mapping", () => {
  it("maps every known group and ignores unknown ones", () => {
    expect(rolesFromGroups(["grp-cab", "grp-sd", "other"], map, "task_executor")).toEqual([
      "cab_member",
      "service_desk_agent",
    ]);
  });

  it("falls back to the default role when no group matches", () => {
    expect(rolesFromGroups(["other"], map, "task_executor")).toEqual(["task_executor"]);
    expect(rolesFromGroups(undefined, map, "task_executor")).toEqual(["task_executor"]);
    expect(rolesFromGroups([], map, null)).toEqual([]);
  });

  it("accepts a single value (SAML) and numeric ids", () => {
    expect(rolesFromGroups("grp-it-admins", map, null)).toEqual(["tenant_admin"]);
    expect(rolesFromGroups([42], map, null)).toEqual(["reviewer"]);
  });

  it("deduplicates and ignores non-string claims", () => {
    expect(rolesFromGroups(["grp-cab", "grp-cab", { x: 1 }, null], map, null)).toEqual(["cab_member"]);
  });

  it("matches email domains case-insensitively", () => {
    expect(emailInDomains("A.User@DemoBank.Example", ["demobank.example"])).toBe(true);
    expect(emailInDomains("a@evil.example", ["demobank.example"])).toBe(false);
    expect(emailInDomains("a@demobank.example.evil", ["demobank.example"])).toBe(false);
    expect(emailInDomains("no-at-sign", ["demobank.example"])).toBe(false);
  });
});
