import { newId } from "@murshid/shared";
import { afterAll, describe, expect, it } from "vitest";
import { config, resetConfig } from "../config";
import { RateLimitedError } from "../errors";
import { closeRedis, consumeRequestBudget, redisClient } from "./limits";
import { enforceRequestLimit } from "./request-limit";

/** The per-person request budget for the API and server actions, on the real Redis (PLAN 6.4). */
const saved = process.env.RATE_LIMIT_PER_MINUTE;

afterAll(async () => {
  if (saved === undefined) delete process.env.RATE_LIMIT_PER_MINUTE;
  else process.env.RATE_LIMIT_PER_MINUTE = saved;
  resetConfig();
  await closeRedis();
});

describe("request rate limit", () => {
  it("allows the budget, then refuses with the seconds left in the window", async () => {
    const redis = redisClient(config().REDIS_URL);
    const key = `test:${newId()}`;
    for (let i = 0; i < 3; i++) expect(await consumeRequestBudget(redis, key, 3)).toEqual({ allowed: true });
    const refused = await consumeRequestBudget(redis, key, 3);
    expect(refused.allowed).toBe(false);
    if (!refused.allowed) expect(refused.retryAfter).toBeGreaterThan(0);
    // Another person has a budget of their own.
    expect(await consumeRequestBudget(redis, `test:${newId()}`, 3)).toEqual({ allowed: true });
    // Zero turns the limit off.
    expect(await consumeRequestBudget(redis, key, 0)).toEqual({ allowed: true });
  });

  it("throws a 429 error for the caller over RATE_LIMIT_PER_MINUTE", async () => {
    process.env.RATE_LIMIT_PER_MINUTE = "2";
    resetConfig();
    const ctx = { tenantId: newId(), userId: newId() };
    await enforceRequestLimit(ctx);
    await enforceRequestLimit(ctx);
    const error = await enforceRequestLimit(ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect(error).toMatchObject({ status: 429, code: "rate_limited" });
  });
});
