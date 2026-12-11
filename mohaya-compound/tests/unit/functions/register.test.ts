import { describe, expect, it, vi } from "vitest";
import { handleRegister, type RegisterDeps } from "../../../supabase/functions/_shared/register.ts";
import { decryptIdentity } from "../../../supabase/functions/_shared/identity.ts";

const ENC_KEY = btoa(String.fromCharCode(...new Uint8Array(32).map((_, i) => i)));

function deps(over: Partial<RegisterDeps> = {}): RegisterDeps {
  return {
    rateLimit: vi.fn(async () => true),
    createAuthUser: vi.fn(async () => "new-user"),
    deleteAuthUser: vi.fn(async () => {}),
    registerResident: vi.fn(async () => {}),
    randomId: () => "rnd",
    hmacKey: "dev-only-identity-hmac-key-not-secret",
    encKey: ENC_KEY,
    ...over,
  };
}

const valid = {
  villaNumber: "٩٩", fullName: "مستخدم تجريبي", mobile: "050 000 0099",
  nationalId: "9000000099", password: "Mohaya2026", confirmPassword: "Mohaya2026",
};

describe("auth-register handler", () => {
  it("creates a pending registration with hashed + encrypted identity", async () => {
    const d = deps();
    const r = await handleRegister(valid, "ip", d);
    expect(r).toEqual({ status: 201, body: { status: "pending" } });
    const args = vi.mocked(d.registerResident).mock.calls[0]![0];
    expect(args).toMatchObject({ userId: "new-user", villaNumber: "99", mobile: "+966500000099", idLast4: "0099" });
    expect(args.idHmac).toMatch(/^[0-9a-f]{64}$/);
    expect(args.idHmac).not.toContain("9000000099");
    expect(await decryptIdentity(ENC_KEY, args.idCipher!)).toBe("9000000099");
    expect(d.createAuthUser).toHaveBeenCalledWith("rnd@accounts.mohaya.invalid", "Mohaya2026");
  });

  it.each([
    [{ confirmPassword: "Mohaya2027" }, "PASSWORDS_DO_NOT_MATCH"],
    [{ password: "short1", confirmPassword: "short1" }, "PASSWORD_TOO_SHORT"],
    [{ password: "onlyletters", confirmPassword: "onlyletters" }, "PASSWORD_TOO_WEAK"],
    [{ mobile: "0401234567" }, "INVALID_MOBILE"],
    [{ nationalId: "123" }, "INVALID_NATIONAL_ID"],
    [{ fullName: "ab" }, "NAME_TOO_SHORT"],
  ])("validates input %#", async (patch, code) => {
    const r = await handleRegister({ ...valid, ...patch }, "ip", deps());
    expect(r).toEqual({ status: 400, body: { error: code } });
  });

  it("rolls back the auth user and returns safe codes on conflicts", async () => {
    const d = deps({ registerResident: vi.fn(async () => { throw new Error("VILLA_ALREADY_REGISTERED"); }) });
    expect(await handleRegister(valid, "ip", d)).toEqual({ status: 409, body: { error: "VILLA_ALREADY_REGISTERED" } });
    expect(d.deleteAuthUser).toHaveBeenCalledWith("new-user");
  });

  it("does not reveal that an identity number is already registered", async () => {
    const d = deps({ registerResident: vi.fn(async () => { throw new Error("IDENTITY_ALREADY_REGISTERED"); }) });
    expect(await handleRegister(valid, "ip", d)).toEqual({ status: 409, body: { error: "CONTACT_MANAGEMENT" } });
  });

  it("hides unexpected database errors", async () => {
    const d = deps({ registerResident: vi.fn(async () => { throw new Error("duplicate key value violates ..."); }) });
    expect(await handleRegister(valid, "ip", d)).toEqual({ status: 500, body: { error: "REGISTRATION_FAILED" } });
  });

  it("is rate limited", async () => {
    expect(await handleRegister(valid, "ip", deps({ rateLimit: vi.fn(async () => false) }))).toEqual({ status: 429, body: { error: "RATE_LIMITED" } });
  });
});
