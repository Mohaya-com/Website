import pg from "pg";

export const DB_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:54329/mohaya_test";

export const IDS = {
  compound: "00000000-0000-4000-8000-000000000001",
  admin: "10000000-0000-4000-8000-000000000001",
  guard: "10000000-0000-4000-8000-000000000002",
  guardNight: "10000000-0000-4000-8000-000000000003",
  resident12: "10000000-0000-4000-8000-000000000012",
  resident27: "10000000-0000-4000-8000-000000000027",
  pending45: "10000000-0000-4000-8000-000000000045",
  suspended60: "10000000-0000-4000-8000-000000000060",
} as const;

export type Who = { id: string; aal?: "aal1" | "aal2" } | "anon" | "service";

/**
 * Runs fn inside a transaction as the given principal (Supabase-style JWT claims)
 * and always rolls back, so tests never affect each other.
 */
export type Q = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;

export async function as<T>(who: Who, fn: (q: Q) => Promise<T>, setup?: (q: Q) => Promise<void>): Promise<T> {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    await client.query("begin");
    if (setup) await setup((sql, params) => client.query(sql, params as unknown[]));
    if (who === "anon") {
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "anon" })]);
      await client.query("set local role anon");
    } else if (who === "service") {
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
      await client.query("set local role service_role");
    } else {
      const claims = { sub: who.id, role: "authenticated", aal: who.aal ?? "aal1" };
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await client.query("set local role authenticated");
    }
    return await fn((sql, params) => client.query(sql, params as unknown[]));
  } finally {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
}

/** Runs several steps in ONE rolled-back transaction, switching principal between steps. */
export async function scenario<T>(fn: (step: (who: Who, f: (q: Q) => Promise<unknown>) => Promise<unknown>, raw: Q) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  const raw: Q = (sql, params) => client.query(sql, params as unknown[]);
  try {
    await client.query("begin");
    const step = async (who: Who, f: (q: Q) => Promise<unknown>) => {
      await client.query("reset role");
      const claims = who === "anon" ? { role: "anon" } : who === "service" ? { role: "service_role" } : { sub: who.id, role: "authenticated", aal: who.aal ?? "aal1" };
      await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      await client.query(`set local role ${who === "anon" ? "anon" : who === "service" ? "service_role" : "authenticated"}`);
      await client.query("savepoint step");
      try {
        const r = await f(raw);
        await client.query("release savepoint step");
        return r;
      } catch (e) {
        await client.query("rollback to savepoint step");
        throw e;
      } finally {
        await client.query("reset role");
      }
    };
    return await fn(step, raw);
  } finally {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
}

/** Expects the promise to fail with a Postgres error whose HINT or message matches. */
export async function expectPgError(p: Promise<unknown>, match: RegExp) {
  try {
    await p;
  } catch (e) {
    const err = e as { hint?: string; message: string; code?: string };
    const text = `${err.hint ?? ""} ${err.message} ${err.code ?? ""}`;
    if (!match.test(text)) throw new Error(`Expected error matching ${match}, got: ${text}`);
    return err;
  }
  throw new Error(`Expected error matching ${match}, but the call succeeded`);
}
