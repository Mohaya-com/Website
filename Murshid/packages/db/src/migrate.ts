/**
 * Applies pending migrations as the owner role (`prisma migrate deploy`).
 *
 *   pnpm db:migrate                    main database
 *   pnpm db:migrate --test             test database
 *   pnpm db:migrate:dev <name>         create a new migration from schema.prisma changes
 *                                      (review the SQL before committing it)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "./main-module";
import { databaseUrls } from "./urls";

const pkgDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const prismaBin = path.join(pkgDir, "node_modules", ".bin", "prisma");

export function migrateDeploy(target: "main" | "test"): void {
  const urls = databaseUrls(target);
  execFileSync(prismaBin, ["migrate", "deploy"], {
    cwd: pkgDir,
    stdio: "inherit",
    env: { ...process.env, DATABASE_OWNER_URL: urls.owner },
  });
}

/**
 * Indexes created in hand-written migration SQL that Prisma cannot express (HNSW, and GIN on
 * tsvector or with trigram operators). The diff would otherwise propose dropping them.
 */
export const SQL_ONLY_INDEXES = [
  "knowledge_chunk_embedding_idx",
  "knowledge_chunk_trgm_idx",
  "knowledge_chunk_tsv_idx",
  "tenant_membership_scim_external_id_key",
] as const;

function withoutSqlOnlyIndexDrops(sql: string): string {
  let out = sql;
  for (const name of SQL_ONLY_INDEXES) {
    out = out.replace(new RegExp(`-- DropIndex\\s*\\nDROP INDEX "app"\\."${name}";\\s*`, "g"), "");
  }
  return out;
}

/** Returns the SQL that would bring the migrations in line with schema.prisma ("" when in sync). */
export function pendingSchemaDiff(): string {
  return withoutSqlOnlyIndexDrops(rawSchemaDiff());
}

function rawSchemaDiff(): string {
  return execFileSync(
    prismaBin,
    [
      "migrate",
      "diff",
      "--from-migrations",
      "prisma/migrations",
      "--to-schema",
      "prisma/schema.prisma",
      "--script",
    ],
    { cwd: pkgDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
    .split("\n")
    .filter((line) => !line.startsWith("-- This is an empty migration."))
    .join("\n")
    .trim();
}

function createMigration(name: string): void {
  const sql = pendingSchemaDiff();
  if (!sql) {
    console.log("schema.prisma and the migrations are in sync; nothing to create.");
    return;
  }
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const dir = path.join(pkgDir, "prisma", "migrations", `${stamp}_${name.replace(/[^a-z0-9_]/gi, "_")}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "migration.sql"), `${sql}\n`);
  console.log(
    `Created ${path.relative(pkgDir, dir)}/migration.sql. Review it, add RLS policies and audit triggers for new tables.`,
  );
}

if (isMainModule(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.includes("--dev")) {
    const name = args.find((a) => !a.startsWith("--"));
    if (!name) {
      console.error("Usage: pnpm db:migrate:dev <migration_name>");
      process.exit(1);
    }
    createMigration(name);
  } else {
    migrateDeploy(args.includes("--test") ? "test" : "main");
  }
}
