/**
 * Creates the database roles, databases and schemas Murshid needs. Run once per environment
 * with a superuser connection (DATABASE_ADMIN_URL). Safe to re-run.
 *
 *   pnpm db:bootstrap            main + shadow databases (main only with NODE_ENV=production)
 *   pnpm db:bootstrap --test     also (re)creates the test database
 *   pnpm db:bootstrap --reset    drops and recreates the main database (development only)
 *
 * Roles (docs/ARCHITECTURE.md §5):
 *   murshid_owner     owns all tables; migrations, seed and framework CLI only
 *   murshid_app       the running app; subject to row-level security
 *   murshid_platform  global framework content and tenant lifecycle
 */
import pg from "pg";
import { isMainModule } from "./main-module";
import { credentials, databaseName, databaseUrls } from "./urls";

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function ensureRole(admin: pg.Client, url: string): Promise<string> {
  const { user, password } = credentials(url);
  const exists = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [user]);
  const verb = exists.rowCount ? "ALTER" : "CREATE";
  await admin.query(
    `${verb} ROLE ${ident(user)} WITH LOGIN PASSWORD ${literal(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
  );
  return user;
}

async function ensureDatabase(
  admin: pg.Client,
  name: string,
  owner: string,
  recreate: boolean,
): Promise<void> {
  if (recreate) {
    await admin.query(`DROP DATABASE IF EXISTS ${ident(name)} WITH (FORCE)`);
  }
  const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!exists.rowCount) {
    await admin.query(
      `CREATE DATABASE ${ident(name)} OWNER ${ident(owner)} ENCODING 'UTF8' TEMPLATE template0`,
    );
  }
}

/**
 * Row-level security keeps a query's own conditions out of index scans unless their operators are
 * leakproof, and PostgreSQL ships enum equality unmarked, though it is an OID comparison that can't
 * fail or reveal anything. Without this, every `status = …` or `status IN (…)` filter reads the
 * tenant's whole table: 51 ms instead of 0.1 ms for the open incidents among 86,000 (load test,
 * docs/load/phase6-load.md). Per database, and only a superuser can run it; a server where nobody
 * can still runs Murshid correctly, just slower. scripts/restore.sh repeats it for a new database.
 */
export const LEAKPROOF_ENUMS =
  "ALTER FUNCTION pg_catalog.enum_eq(anyenum, anyenum) LEAKPROOF; ALTER FUNCTION pg_catalog.enum_ne(anyenum, anyenum) LEAKPROOF";

async function prepareDatabase(
  adminUrl: string,
  name: string,
  roles: { owner: string; app: string; platform: string },
) {
  const u = new URL(adminUrl);
  u.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: u.toString() });
  await client.connect();
  try {
    await client.query(`REVOKE ALL ON DATABASE ${ident(name)} FROM PUBLIC`);
    for (const role of [roles.owner, roles.app, roles.platform]) {
      await client.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${ident(name)} TO ${ident(role)}`);
    }
    await client.query(`GRANT CREATE ON DATABASE ${ident(name)} TO ${ident(roles.owner)}`);
    // pgvector is not a trusted extension: only a superuser can create it (knowledge embeddings).
    await client.query("CREATE EXTENSION IF NOT EXISTS vector SCHEMA public");
    try {
      await client.query(LEAKPROOF_ENUMS);
    } catch (error) {
      // A managed PostgreSQL may have no superuser. Murshid stays correct, only slower on large tables.
      console.warn(
        `Could not mark enum equality leakproof in ${name} (${error instanceof Error ? error.message : error}). ` +
          "Ask a superuser to run deploy/sql/bootstrap.sql's LEAKPROOF step (docs/load/README.md).",
      );
    }
    await client.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
    await client.query(`GRANT ALL ON SCHEMA public TO ${ident(roles.owner)}`);
    for (const schema of ["app", "auth"]) {
      await client.query(`CREATE SCHEMA IF NOT EXISTS ${schema} AUTHORIZATION ${ident(roles.owner)}`);
    }
  } finally {
    await client.end();
  }
}

export async function bootstrap(options: {
  test: boolean;
  recreateTest?: boolean;
  resetMain?: boolean;
}): Promise<void> {
  const main = databaseUrls("main");
  if (!main.admin) throw new Error("DATABASE_ADMIN_URL is not set (superuser connection for bootstrap).");
  const admin = new pg.Client({ connectionString: main.admin });
  await admin.connect();
  try {
    const roles = {
      owner: await ensureRole(admin, main.owner),
      app: await ensureRole(admin, main.app),
      platform: await ensureRole(admin, main.platform),
    };
    const targets: Array<{ name: string; recreate: boolean }> = [
      { name: databaseName(main.owner), recreate: options.resetMain ?? false },
    ];
    // The shadow database serves `pnpm db:migrate:dev` only; production has no use for it.
    if (process.env.NODE_ENV !== "production") targets.push({ name: databaseName(main.shadowOwner), recreate: true });
    if (options.test) {
      targets.push({
        name: databaseName(databaseUrls("test").owner),
        recreate: options.recreateTest ?? true,
      });
    }
    for (const target of targets) {
      await ensureDatabase(admin, target.name, roles.owner, target.recreate);
      await prepareDatabase(main.admin, target.name, roles);
    }
    console.log(
      `Bootstrapped roles (${Object.values(roles).join(", ")}) and databases (${targets.map((t) => t.name).join(", ")}).`,
    );
  } finally {
    await admin.end();
  }
}

if (isMainModule(import.meta.url)) {
  if (process.argv.includes("--reset") && process.env.NODE_ENV === "production") {
    console.error("Refusing to drop the main database in production.");
    process.exit(1);
  }
  bootstrap({ test: process.argv.includes("--test"), resetMain: process.argv.includes("--reset") }).catch(
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
