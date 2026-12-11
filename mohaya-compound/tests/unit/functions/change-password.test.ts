import { describe, expect, it, vi } from "vitest";
import { CHANGE_PASSWORD_LIMIT, handleChangePassword, type ChangePasswordDeps } from "../../../supabase/functions/_shared/change-password.ts";

const valid = { currentPassword: "Mohaya!2026", newPassword: "NewSynthetic2027" };

function deps(over: Partial<ChangePasswordDeps> = {}): ChangePasswordDeps {
  return {
    caller: vi.fn(async () => ({ id: "u1", email: "u1@accounts.mohaya.invalid" })),
    rateLimit: vi.fn(async () => true),
    verifyPassword: vi.fn(async () => true),
    updatePassword: vi.fn(async () => {}),
    audit: vi.fn(async () => {}),
    ...over,
  };
}

describe("change-password", () => {
  it("checks the current password, updates and audits", async () => {
    const dp = deps();
    expect(await handleChangePassword(valid, true, dp)).toEqual({ status: 200, body: { ok: true } });
    expect(dp.verifyPassword).toHaveBeenCalledWith("u1@accounts.mohaya.invalid", "Mohaya!2026");
    expect(dp.updatePassword).toHaveBeenCalledWith("u1", "NewSynthetic2027");
    expect(dp.audit).toHaveBeenCalledWith("u1");
  });

  it("refuses a wrong current password without changing anything", async () => {
    const dp = deps({ verifyPassword: vi.fn(async () => false) });
    expect(await handleChangePassword(valid, true, dp)).toEqual({ status: 400, body: { error: "WRONG_PASSWORD" } });
    expect(dp.updatePassword).not.toHaveBeenCalled();
  });

  it("requires a signed-in caller", async () => {
    expect((await handleChangePassword(valid, false, deps())).status).toBe(401);
    const dp = deps({ caller: vi.fn(async () => null) });
    expect((await handleChangePassword(valid, true, dp)).status).toBe(401);
    expect(dp.verifyPassword).not.toHaveBeenCalled();
  });

  it("validates the new password", async () => {
    for (const [patch, code] of [
      [{ newPassword: "short1" }, "PASSWORD_TOO_SHORT"],
      [{ newPassword: "onlyletters" }, "PASSWORD_TOO_WEAK"],
      [{ newPassword: "Mohaya!2026" }, "SAME_PASSWORD"],
      [{ currentPassword: "" }, "CURRENT_REQUIRED"],
    ] as const) {
      const dp = deps();
      expect(await handleChangePassword({ ...valid, ...patch }, true, dp)).toEqual({ status: 400, body: { error: code } });
      expect(dp.verifyPassword).not.toHaveBeenCalled();
    }
  });

  it("throttles per user before checking the password", async () => {
    const dp = deps({ rateLimit: vi.fn(async () => false) });
    expect(await handleChangePassword(valid, true, dp)).toEqual({ status: 429, body: { error: "RATE_LIMITED" } });
    expect(dp.rateLimit).toHaveBeenCalledWith("change-password:u1", CHANGE_PASSWORD_LIMIT.max, CHANGE_PASSWORD_LIMIT.windowSeconds);
    expect(dp.verifyPassword).not.toHaveBeenCalled();
  });
});
