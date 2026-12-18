import { describe, expect, it } from "vitest";
import { auditActionLabel } from "./index";

describe("auditActionLabel", () => {
  it("uses named labels for events and composes labels for row changes", () => {
    expect(auditActionLabel("auth.sign_in")?.en).toBe("Signed in");
    expect(auditActionLabel("role_assignment.insert")).toEqual({
      ar: "إضافة إسناد دور",
      en: "Role assignment created",
    });
    expect(auditActionLabel("break_glass_grant.update")?.en).toBe("Break-glass grant updated");
    expect(auditActionLabel("unknown_table.insert")).toBeNull();
    expect(auditActionLabel("nodot")).toBeNull();
  });
});
