import { describe, expect, it, vi } from "vitest";
import { handleCreateStaff, type CreateStaffDeps } from "../../../supabase/functions/_shared/create-staff.ts";

const C = "00000000-0000-4000-8000-000000000001";
const valid = { compoundId: C, role: "SECURITY_GUARD", fullName: "Gate Guard Sample", username: "Guard.Sample", employeeId: "g-2001", mobile: "0500000999", password: "Synthetic2026" };

function deps(over: Partial<CreateStaffDeps> = {}): CreateStaffDeps {
  return {
    callerContext: vi.fn(async () => ({ memberships: [{ role: "ADMIN", compound_id: C }], aal: "aal2" })),
    rateLimit: vi.fn(async () => true),
    createAuthUser: vi.fn(async () => "new-staff"),
    deleteAuthUser: vi.fn(async () => {}),
    createProfile: vi.fn(async () => {}),
    randomId: () => "rnd",
    ...over,
  };
}

describe("admin-create-staff", () => {
  it("creates the account with normalized fields and an opaque email", async () => {
    const dp = deps();
    const r = await handleCreateStaff(valid, true, dp);
    expect(r).toEqual({ status: 201, body: { id: "new-staff" } });
    expect(dp.createAuthUser).toHaveBeenCalledWith("rnd@accounts.mohaya.invalid", "Synthetic2026");
    expect(dp.createProfile).toHaveBeenCalledWith({ userId: "new-staff", compoundId: C, role: "SECURITY_GUARD", fullName: "Gate Guard Sample",
      username: "guard.sample", employeeId: "G-2001", mobile: "+966500000999" });
  });

  it("rejects missing token, non-admins and admins without MFA before creating anything", async () => {
    expect((await handleCreateStaff(valid, false, deps())).status).toBe(401);
    for (const ctx of [null, { memberships: [{ role: "SECURITY_GUARD", compound_id: C }], aal: "aal2" }, { memberships: [{ role: "ADMIN", compound_id: C }], aal: "aal1" }]) {
      const dp = deps({ callerContext: vi.fn(async () => ctx) });
      const r = await handleCreateStaff(valid, true, dp);
      expect(r.status).toBe(ctx ? 403 : 401);
      expect(dp.createAuthUser).not.toHaveBeenCalled();
    }
  });

  it("validates input", async () => {
    for (const [patch, code] of [
      [{ role: "RESIDENT" }, undefined], [{ username: "a b" }, "INVALID_USERNAME"], [{ mobile: "123" }, "INVALID_MOBILE"],
      [{ password: "short1" }, "PASSWORD_TOO_SHORT"], [{ password: "onlyletters" }, "PASSWORD_TOO_WEAK"],
    ] as const) {
      const r = await handleCreateStaff({ ...valid, ...patch }, true, deps());
      expect(r.status).toBe(400);
      if (code) expect(r.body).toEqual({ error: code });
    }
  });

  it("removes the auth user when the profile can't be created", async () => {
    for (const [err, status, code] of [["23505", 409, "USERNAME_TAKEN"], ["FORBIDDEN", 403, "FORBIDDEN"], ["boom", 500, "CREATE_FAILED"]] as const) {
      const dp = deps({ createProfile: vi.fn(async () => { throw new Error(err); }) });
      const r = await handleCreateStaff(valid, true, dp);
      expect(r).toEqual({ status, body: { error: code } });
      expect(dp.deleteAuthUser).toHaveBeenCalledWith("new-staff");
    }
  });

  it("is rate limited per compound", async () => {
    const r = await handleCreateStaff(valid, true, deps({ rateLimit: vi.fn(async () => false) }));
    expect(r.status).toBe(429);
  });
});
