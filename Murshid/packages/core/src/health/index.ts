import { db, EXPECTED_MIGRATION } from "@murshid/db";
import { config } from "../config";
import { redisClient } from "../auth";

export interface CheckResult {
  status: "ok" | "fail";
  latencyMs: number;
  error?: string;
}

export interface ReadinessReport {
  status: "ok" | "fail";
  checks: Record<"database" | "migrations" | "redis", CheckResult>;
  workerHeartbeatAgeSeconds: number | null;
}

/** Redis key the worker refreshes every few seconds. */
export const WORKER_HEARTBEAT_KEY = "murshid:worker:heartbeat";

async function timed(fn: () => Promise<unknown>, timeoutMs = 2000): Promise<CheckResult> {
  const started = performance.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`timeout after ${timeoutMs} ms`)), timeoutMs),
      ),
    ]);
    return { status: "ok", latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    return {
      status: "fail",
      latencyMs: Math.round(performance.now() - started),
      error: error instanceof Error ? error.message.split("\n")[0] : "error",
    };
  }
}

/**
 * Why the database's migrations don't suit this build, or null when they do. Migration names
 * start with a timestamp, so they sort in order. A database ahead of the build is fine: during a
 * rolling upgrade the migration job runs first and the previous version keeps serving, so every
 * migration must leave the previous version working (add, then remove in a later release).
 */
export function migrationProblem(
  status: { latest: string | null; failed: number } | undefined,
  expected: string,
): string | null {
  if (status?.failed) return `${status.failed} migration(s) failed; see docs/ops/UPGRADE.md`;
  const latest = status?.latest ?? null;
  if (latest === null || latest < expected)
    return `database is behind: expected ${expected}, database has ${latest ?? "none"}`;
  return null;
}

/**
 * Readiness of this process's dependencies. The worker heartbeat is reported but does not fail
 * readiness: the web tier can serve while the worker restarts.
 */
export async function readiness(): Promise<ReadinessReport> {
  const redis = redisClient(config().REDIS_URL);
  const [database, migrations, cache] = await Promise.all([
    timed(() => db("app").$queryRaw`SELECT 1`),
    timed(async () => {
      const [row] = await db("app").$queryRaw<
        Array<{ latest: string | null; failed: number }>
      >`SELECT * FROM app.migration_status()`;
      const problem = migrationProblem(row, EXPECTED_MIGRATION);
      if (problem) throw new Error(problem);
    }),
    timed(() => redis.ping()),
  ]);
  const beat = await redis.get(WORKER_HEARTBEAT_KEY).catch(() => null);
  const heartbeatAge = beat ? Math.max(0, Math.round((Date.now() - Number(beat)) / 1000)) : null;
  const checks = { database, migrations, redis: cache };
  return {
    status: Object.values(checks).every((c) => c.status === "ok") ? "ok" : "fail",
    checks,
    workerHeartbeatAgeSeconds: heartbeatAge,
  };
}
