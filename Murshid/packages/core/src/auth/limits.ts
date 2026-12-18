import { createHash } from "node:crypto";
import { Redis } from "ioredis";

/**
 * Redis-backed counters for Better Auth's rate limiter and for account lockout. Both use an
 * atomic fixed window: the check and the increment happen in one Lua call.
 */
const CONSUME = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current >= tonumber(ARGV[1]) then
  return {0, redis.call('TTL', KEYS[1])}
end
current = redis.call('INCR', KEYS[1])
if current == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return {1, current}
`;

const INCR = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {current, redis.call('TTL', KEYS[1])}
`;

const cache = globalThis as unknown as { __murshidRedis?: Map<string, Redis> };

export function redisClient(url: string): Redis {
  cache.__murshidRedis ??= new Map();
  let client = cache.__murshidRedis.get(url);
  if (!client) {
    client = new Redis(url, { maxRetriesPerRequest: 2, enableOfflineQueue: true, lazyConnect: false });
    cache.__murshidRedis.set(url, client);
  }
  return client;
}

export async function closeRedis(): Promise<void> {
  const clients = [...(cache.__murshidRedis?.values() ?? [])];
  cache.__murshidRedis?.clear();
  await Promise.all(clients.map((c) => c.quit().catch(() => undefined)));
}

/** Better Auth BetterAuthRateLimitStorage on Redis. */
export function redisRateLimitStorage(redis: Redis, prefix = "murshid:rl:") {
  return {
    async consume(key: string, rule: { window: number; max: number }) {
      const [allowed, value] = (await redis.eval(CONSUME, 1, `${prefix}${key}`, rule.max, rule.window)) as [
        number,
        number,
      ];
      return allowed === 1
        ? { allowed: true, retryAfter: null }
        : { allowed: false, retryAfter: Math.max(1, value) };
    },
  };
}

export interface LockoutPolicy {
  maxAttempts: number;
  windowMinutes: number;
}

export interface Lockout {
  /** Seconds until the lock lifts, or null when not locked. */
  lockedFor(identifier: string): Promise<number | null>;
  /** Records a failure; returns the attempt count and whether the account is now locked. */
  fail(identifier: string): Promise<{ attempts: number; locked: boolean }>;
  reset(identifier: string): Promise<void>;
}

/** Locks an identifier (an email) after too many failed sign-ins within the window. */
export function redisLockout(redis: Redis, policy: LockoutPolicy, prefix = "murshid:lockout:"): Lockout {
  const key = (id: string) =>
    `${prefix}${createHash("sha256").update(id.trim().toLowerCase()).digest("hex")}`;
  return {
    async lockedFor(identifier) {
      const k = key(identifier);
      const [count, ttl] = await Promise.all([redis.get(k), redis.ttl(k)]);
      return Number(count ?? 0) >= policy.maxAttempts ? Math.max(1, ttl) : null;
    },
    async fail(identifier) {
      const [attempts] = (await redis.eval(INCR, 1, key(identifier), policy.windowMinutes * 60)) as [
        number,
        number,
      ];
      return { attempts, locked: attempts >= policy.maxAttempts };
    },
    async reset(identifier) {
      await redis.del(key(identifier));
    },
  };
}
