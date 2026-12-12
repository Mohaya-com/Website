import { describe, expect, it, vi } from "vitest";
import { handleLogin, type LoginDeps } from "../../../supabase/functions/_shared/login.ts";

function deps(over: Partial<LoginDeps> = {}): LoginDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    rateLimit: vi.fn(async () => true),
    resetRateLimit: vi.fn(async () => {}),
    resolve: vi.fn(async (role, ident) =>
      role === "RESIDENT" && ident === "12" ? { user_id: "u12", email: "u12@accounts.mohaya.invalid", status: "active" } : null),
    signIn: vi.fn(async (email: string, pw: string) => {
      calls.push(`signIn:${email}`);
      return email === "u12@accounts.mohaya.invalid" && pw === "Correct1pw"
        ? { access_token: "at", refresh_token: "rt", expires_in: 3600 }
        : null;
    }),
    signOut: vi.fn(async () => {}),
    randomId: () => "rnd",
    ...over,
  };
}

describe("auth-login handler", () => {
  it("logs a resident in with villa number + password", async () => {
    const d = deps();
    const r = await handleLogin({ role: "RESIDENT", identifier: "١٢", password: "Correct1pw" }, "1.1.1.1", d);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ role: "RESIDENT", mfa_required: false, session: { access_token: "at" } });
    expect(d.resetRateLimit).toHaveBeenCalledWith("login:acct:RESIDENT:12");
  });

  it("returns the same error for unknown account and wrong password (no enumeration)", async () => {
    const d = deps();
    const unknown = await handleLogin({ role: "RESIDENT", identifier: "999", password: "x" }, "ip", d);
    const wrong = await handleLogin({ role: "RESIDENT", identifier: "12", password: "wrong" }, "ip", d);
    expect(unknown).toEqual(wrong);
    expect(unknown).toEqual({ status: 401, body: { error: "INVALID_CREDENTIALS" } });
    // Unknown accounts still run a password check (timing equalisation)
    expect(d.calls).toContain("signIn:rnd@accounts.mohaya.invalid");
  });

  it("rate limits per IP and per account", async () => {
    const d = deps({ rateLimit: vi.fn(async (bucket: string) => !bucket.startsWith("login:acct")) });
    const r = await handleLogin({ role: "RESIDENT", identifier: "12", password: "Correct1pw" }, "ip", d);
    expect(r).toEqual({ status: 429, body: { error: "RATE_LIMITED" } });
    expect(d.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ["pending", "ACCOUNT_PENDING"],
    ["rejected", "ACCOUNT_REJECTED"],
    ["suspended", "ACCOUNT_SUSPENDED"],
  ])("reveals %s status only after a correct password, and revokes the session", async (status, code) => {
    const d = deps({ resolve: vi.fn(async () => ({ user_id: "u12", email: "u12@accounts.mohaya.invalid", status })) });
    const ok = await handleLogin({ role: "RESIDENT", identifier: "12", password: "Correct1pw" }, "ip", d);
    expect(ok).toEqual({ status: 403, body: { error: code } });
    expect(d.signOut).toHaveBeenCalledWith("at");
    const bad = await handleLogin({ role: "RESIDENT", identifier: "12", password: "nope" }, "ip", d);
    expect(bad.body).toEqual({ error: "INVALID_CREDENTIALS" });
  });

  it("flags MFA for admins", async () => {
    const d = deps({ resolve: vi.fn(async () => ({ user_id: "a", email: "u12@accounts.mohaya.invalid", status: "active" })) });
    const r = await handleLogin({ role: "ADMIN", identifier: "admin.demo", password: "Correct1pw" }, "ip", d);
    expect(r.body).toMatchObject({ mfa_required: true });
  });

  it("rejects malformed input", async () => {
    const r = await handleLogin({ role: "ROOT", identifier: "x", password: "y" }, "ip", deps());
    expect(r).toEqual({ status: 400, body: { error: "INVALID_INPUT" } });
  });

  it("never includes the password in the response", async () => {
    const r = await handleLogin({ role: "RESIDENT", identifier: "12", password: "Correct1pw" }, "ip", deps());
    expect(JSON.stringify(r)).not.toContain("Correct1pw");
  });
});
