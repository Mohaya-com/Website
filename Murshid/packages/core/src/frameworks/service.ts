import { readFile } from "node:fs/promises";
import path from "node:path";
import { requirePermission, type RequestContext } from "../context";
import { importFrameworkPack, type ImportOptions, type ImportResult } from "./importer";
import { parsePack } from "./parse";

/** Tenant Admin upload of a tenant-specific pack (admin/frameworks). */
export async function importTenantPack(
  ctx: RequestContext,
  input: { text: string; fileName: string; dryRun: boolean },
): Promise<ImportResult> {
  requirePermission(ctx, "framework:import");
  const parsed = parsePack(input.text, input.fileName);
  return importFrameworkPack(parsed, {
    scope: { kind: "tenant", tenantId: ctx.tenantId },
    fileName: input.fileName,
    dryRun: input.dryRun,
    recordDryRun: true,
    actor: { userId: ctx.userId, requestId: ctx.requestId },
  });
}

/** Reads and imports a pack file (CLI and seed). */
export async function importPackFile(
  file: string,
  options: Omit<ImportOptions, "fileName">,
): Promise<ImportResult> {
  const text = await readFile(file, "utf8");
  const fileName = path.basename(file);
  return importFrameworkPack(parsePack(text, fileName), { ...options, fileName });
}
