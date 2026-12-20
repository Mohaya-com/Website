import { config } from "../config";
import type { RequestContext } from "../context";
import { RateLimitedError } from "../errors";
import { logger } from "../logger";
import { consumeRequestBudget, redisClient } from "./limits";

/** Throws RateLimitedError when the caller has used this minute's request budget. */
export async function enforceRequestLimit(ctx: Pick<RequestContext, "tenantId" | "userId">): Promise<void> {
  const cfg = config();
  if (cfg.RATE_LIMIT_PER_MINUTE <= 0) return;
  let result: Awaited<ReturnType<typeof consumeRequestBudget>>;
  try {
    result = await consumeRequestBudget(redisClient(cfg.REDIS_URL), `${ctx.tenantId}:${ctx.userId}`, cfg.RATE_LIMIT_PER_MINUTE);
  } catch (error) {
    logger().warn({ err: error instanceof Error ? error.message : String(error) }, "request rate limit unavailable; letting the request through");
    return;
  }
  if (!result.allowed) throw new RateLimitedError(result.retryAfter);
}
