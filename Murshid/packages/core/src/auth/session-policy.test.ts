import { describe, expect, it } from "vitest";
import { sessionState } from "./session-policy";

const MIN = 60_000;
const t0 = new Date("2026-12-18T08:00:00Z");
const at = (minutes: number) => new Date(t0.getTime() + minutes * MIN);
const policy = { idleMinutes: 30, absoluteMinutes: 720 };

/** A session created at t0 whose last activity was at `lastActivity` minutes. */
const session = (lastActivity: number) => ({
  createdAt: t0,
  expiresAt: at(lastActivity + policy.idleMinutes),
});

describe("session timeouts", () => {
  it("is valid while active within the idle window", () => {
    const state = sessionState(session(0), policy, at(29));
    expect(state).toMatchObject({ valid: true, lastActivityAt: t0, idleExpiresAt: at(30) });
  });

  it("expires after the idle timeout without activity", () => {
    expect(sessionState(session(0), policy, at(30))).toEqual({ valid: false, reason: "idle" });
  });

  it("keeps an active session alive until the absolute lifetime", () => {
    expect(sessionState(session(700), policy, at(719)).valid).toBe(true);
    expect(sessionState(session(715), policy, at(720))).toEqual({ valid: false, reason: "absolute" });
  });

  it("caps the reported expiry at the absolute lifetime", () => {
    const state = sessionState(session(710), policy, at(711));
    expect(state.valid && state.idleExpiresAt).toEqual(at(720));
  });

  it("applies a stricter tenant idle timeout, never a looser one", () => {
    expect(sessionState(session(0), { ...policy, tenantIdleMinutes: 10 }, at(10))).toEqual({
      valid: false,
      reason: "idle",
    });
    expect(sessionState(session(0), { ...policy, tenantIdleMinutes: 10 }, at(9)).valid).toBe(true);
    expect(sessionState(session(0), { ...policy, tenantIdleMinutes: 60 }, at(30))).toEqual({
      valid: false,
      reason: "idle",
    });
  });
});
