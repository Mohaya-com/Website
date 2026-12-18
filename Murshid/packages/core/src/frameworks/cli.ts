/**
 * Imports framework packs.
 *
 *   pnpm framework:import frameworks/sama-itgf.yaml [more.yaml…] [--dry-run] [--tenant <slug>]
 *
 * Without --tenant the pack is global (platform role). With --tenant it belongs to that tenant.
 */
import path from "node:path";
import { db, disconnectAll } from "@murshid/db";
import { formatIssue, PackValidationError } from "./parse";
import { importPackFile } from "./service";
import type { ImportResult, PackScope } from "./importer";
import { AppError } from "../errors";

function printResult(file: string, r: ImportResult): void {
  const verb = r.dryRun ? "would be" : "was";
  const what = {
    create: "created",
    update: "updated in place",
    new_version: `imported as a new version (supersedes ${r.baseVersion})`,
    unchanged: "unchanged",
  }[r.mode];
  console.log(
    `${path.basename(file)}: ${r.code} ${r.version} ${r.mode === "unchanged" ? "is unchanged" : `${verb} ${what}`}`,
  );
  const show = (label: string, list: ImportResult["diff"]["added"]) => {
    if (list.length === 0) return;
    const byKind = new Map<string, string[]>();
    for (const e of list)
      byKind.set(e.kind, [
        ...(byKind.get(e.kind) ?? []),
        e.fields ? `${e.key} (${e.fields.join(", ")})` : e.key,
      ]);
    for (const [kind, keys] of byKind)
      console.log(
        `  ${label} ${kind}: ${keys.length > 12 ? `${keys.slice(0, 12).join("; ")} … +${keys.length - 12}` : keys.join("; ")}`,
      );
  };
  show("+", r.diff.added);
  show("~", r.diff.changed);
  show("-", r.diff.removed);
  if (r.pendingMappings.length > 0)
    console.log(`  pending mappings (target framework not loaded): ${r.pendingMappings.join(", ")}`);
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const tenantIdx = args.indexOf("--tenant");
  const tenantSlug = tenantIdx >= 0 ? args[tenantIdx + 1] : undefined;
  const files = args.filter((a, i) => !a.startsWith("--") && !(tenantIdx >= 0 && i === tenantIdx + 1));
  if (files.length === 0) {
    console.error("Usage: pnpm framework:import <pack.yaml> [more…] [--dry-run] [--tenant <slug>]");
    return 1;
  }
  let scope: PackScope = { kind: "global" };
  if (tenantSlug) {
    const tenants = await db("platform").$queryRaw<
      Array<{ id: string; slug: string }>
    >`SELECT id, slug FROM app.platform_list_tenants()`;
    const tenant = tenants.find((t) => t.slug === tenantSlug);
    if (!tenant) {
      console.error(`Unknown tenant: ${tenantSlug}`);
      return 1;
    }
    scope = { kind: "tenant", tenantId: tenant.id };
  }
  let failed = 0;
  const cwd = process.env.INIT_CWD ?? process.cwd();
  for (const file of files) {
    const full = path.resolve(cwd, file);
    try {
      printResult(full, await importPackFile(full, { scope, dryRun }));
    } catch (e) {
      failed++;
      if (e instanceof PackValidationError) {
        console.error(`${e.fileName}: ${e.issues.length} problem(s)`);
        for (const issue of e.issues) console.error(`  ${formatIssue(issue)}`);
      } else if (e instanceof AppError) console.error(`${path.basename(full)}: ${e.message}`);
      else throw e;
    }
  }
  return failed > 0 ? 1 : 0;
}

main()
  .then(async (code) => {
    await disconnectAll();
    process.exit(code);
  })
  .catch(async (e) => {
    console.error(e);
    await disconnectAll();
    process.exit(1);
  });
