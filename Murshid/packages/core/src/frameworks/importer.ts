import { Prisma, withTenant, type Tx } from "@murshid/db";
import { newId } from "@murshid/shared";
import { ConflictError } from "../errors";
import {
  diffFrameworks,
  isEmptyDiff,
  naturalCompare,
  normalizePack,
  type FrameworkDiff,
  type NormalizedFramework,
  type Text,
} from "./normalize";
import type { ParsedPack } from "./parse";

export type PackScope = { kind: "global" } | { kind: "tenant"; tenantId: string };

export interface ImportOptions {
  scope: PackScope;
  fileName: string;
  dryRun?: boolean;
  /** Write a FrameworkImport row for a dry run too (admin upload previews). */
  recordDryRun?: boolean;
  actor?: { userId?: string | null; requestId?: string | null };
}

export type ImportMode = "create" | "update" | "new_version" | "unchanged";

export interface ImportResult {
  mode: ImportMode;
  dryRun: boolean;
  frameworkId: string | null;
  code: string;
  version: string;
  /** The version the diff compares against. */
  baseVersion: string | null;
  hash: string;
  diff: FrameworkDiff;
  /** Mappings from this framework whose target framework is not loaded yet. */
  pendingMappings: string[];
}

/** Kinds that cannot be removed in place: removing regulatory structure needs a new version. */
const STRUCTURAL = new Set(["domain", "control", "requirement", "maturity_model", "level", "criterion"]);

const json = (t: Text | null): Prisma.InputJsonValue | undefined =>
  t ? (t as unknown as Prisma.InputJsonValue) : undefined;
/** Optional text: NULL in the database when the pack leaves it out. */
const optionalJson = (t: Text | null) => (t ? (t as unknown as Prisma.InputJsonValue) : Prisma.DbNull);

/**
 * Imports a parsed framework pack. Idempotent: the same content is a no-op. A pack with an
 * existing version updates it in place (text corrections, additions); a new version creates a
 * new framework row that supersedes the previous one. Global packs are written by the platform
 * role, tenant packs by the app role inside the tenant's context.
 */
export async function importFrameworkPack(parsed: ParsedPack, options: ImportOptions): Promise<ImportResult> {
  const tenantId = options.scope.kind === "tenant" ? options.scope.tenantId : null;
  const after = normalizePack(parsed.pack);
  return withTenant(
    {
      tenantId,
      userId: options.actor?.userId ?? null,
      actorType: options.scope.kind === "global" ? "platform" : undefined,
      requestId: options.actor?.requestId ?? null,
    },
    async (tx) => {
      const versions = await tx.framework.findMany({
        where: { tenantId, code: after.framework.code },
        orderBy: { createdAt: "desc" },
        select: { id: true, version: true, packHash: true, status: true },
      });
      const same = versions.find((v) => v.version === after.framework.version);
      const latest = versions[0];
      let mode: ImportMode;
      let base: { id: string; version: string } | null = null;
      let diff: FrameworkDiff;
      if (same) {
        base = same;
        diff = diffFrameworks(await loadNormalized(tx, same.id), after);
        mode = same.packHash === parsed.hash || isEmptyDiff(diff) ? "unchanged" : "update";
        const removed = diff.removed.filter((d) => STRUCTURAL.has(d.kind));
        if (mode === "update" && removed.length > 0) {
          throw new ConflictError(
            `Version ${same.version} already exists. Removing ${removed.map((r) => `${r.kind} ${r.key}`).join(", ")} requires a new version.`,
            { removed },
          );
        }
      } else if (latest) {
        base = latest;
        diff = diffFrameworks(await loadNormalized(tx, latest.id), after);
        mode = "new_version";
      } else {
        diff = diffFrameworks(null, after);
        mode = "create";
      }

      const pendingMappings = await unresolvedTargets(tx, after, tenantId);
      const dryRun = options.dryRun ?? false;
      const result: ImportResult = {
        mode,
        dryRun,
        frameworkId: same?.id ?? null,
        code: after.framework.code,
        version: after.framework.version,
        baseVersion: base?.version ?? null,
        hash: parsed.hash,
        diff,
        pendingMappings,
      };
      if (dryRun || mode === "unchanged") {
        if (dryRun && options.recordDryRun) await recordImport(tx, result, tenantId, options);
        return result;
      }

      await tx.$queryRaw`SELECT set_config('app.audit_reason', ${`framework import: ${options.fileName}`}, true)`;
      const frameworkId = same?.id ?? newId();
      await writeFramework(tx, {
        frameworkId,
        tenantId,
        norm: after,
        hash: parsed.hash,
        supersedesId: mode === "new_version" ? latest!.id : null,
      });
      if (
        mode === "new_version" &&
        after.framework.status === "published" &&
        latest!.status === "published"
      ) {
        await tx.framework.update({ where: { id: latest!.id }, data: { status: "retired" } });
      }
      if (mode !== "update" || same?.id === latest?.id)
        await repointMappings(tx, after.framework.code, frameworkId);
      result.frameworkId = frameworkId;
      await recordImport(tx, result, tenantId, options);
      return result;
    },
    { role: options.scope.kind === "global" ? "platform" : "app", timeoutMs: 120_000 },
  );
}

async function recordImport(tx: Tx, result: ImportResult, tenantId: string | null, options: ImportOptions) {
  await tx.frameworkImport.create({
    data: {
      id: newId(),
      tenantId,
      frameworkId: result.frameworkId,
      code: result.code,
      version: result.version,
      fileName: options.fileName.slice(0, 255),
      packHash: result.hash,
      dryRun: result.dryRun,
      diff: {
        mode: result.mode,
        baseVersion: result.baseVersion,
        ...result.diff,
        pendingMappings: result.pendingMappings,
      } as unknown as Prisma.InputJsonValue,
      importedById: options.actor?.userId ?? null,
    },
  });
}

async function writeFramework(
  tx: Tx,
  input: {
    frameworkId: string;
    tenantId: string | null;
    norm: NormalizedFramework;
    hash: string;
    supersedesId: string | null;
  },
) {
  const { frameworkId, tenantId, norm } = input;
  const f = norm.framework;
  const frameworkData = {
    name: json(f.name)!,
    issuer: json(f.issuer)!,
    description: optionalJson(f.description),
    status: f.status,
    isStub: f.isStub,
    effectiveDate: f.effectiveDate ? new Date(`${f.effectiveDate}T00:00:00Z`) : null,
    sourceNote: f.sourceNote,
    packHash: input.hash,
    importedAt: new Date(),
  };
  await tx.framework.upsert({
    where: { id: frameworkId },
    create: {
      id: frameworkId,
      tenantId,
      code: f.code,
      version: f.version,
      supersedesId: input.supersedesId,
      ...frameworkData,
    },
    update: frameworkData,
  });

  const domainIds = new Map<string, string>();
  for (const d of Object.values(norm.domains)) {
    const row = await tx.frameworkDomain.upsert({
      where: { frameworkId_code: { frameworkId, code: d.code } },
      create: {
        id: newId(),
        tenantId,
        frameworkId,
        code: d.code,
        title: json(d.title)!,
        titleStatus: d.titleStatus,
        sortOrder: d.sortOrder,
      },
      update: { title: json(d.title)!, titleStatus: d.titleStatus, sortOrder: d.sortOrder },
      select: { id: true },
    });
    domainIds.set(d.code, row.id);
  }

  const controlIds = new Map<string, string>();
  // Parents come before children in pack order (sortOrder is a depth-first walk).
  for (const c of Object.values(norm.controls).sort((a, b) => a.sortOrder - b.sortOrder)) {
    const data = {
      domainId: domainIds.get(c.domainCode)!,
      parentId: c.parentCode ? controlIds.get(c.parentCode)! : null,
      title: json(c.title)!,
      titleStatus: c.titleStatus,
      principle: optionalJson(c.principle),
      objective: optionalJson(c.objective),
      textStatus: c.textStatus,
      sortOrder: c.sortOrder,
    };
    const row = await tx.control.upsert({
      where: { frameworkId_code: { frameworkId, code: c.code } },
      create: { id: newId(), tenantId, frameworkId, code: c.code, ...data },
      update: data,
      select: { id: true },
    });
    controlIds.set(c.code, row.id);
  }

  for (const r of Object.values(norm.requirements)) {
    const controlId = controlIds.get(r.controlCode)!;
    const data = {
      type: r.type as never,
      text: json(r.text)!,
      textStatus: r.textStatus,
      evidenceHints: r.evidenceHints,
      sortOrder: r.sortOrder,
    };
    await tx.controlRequirement.upsert({
      where: { controlId_code: { controlId, code: r.code } },
      create: { id: newId(), tenantId, frameworkId, controlId, code: r.code, ...data },
      update: data,
    });
  }

  if (norm.maturityModel) {
    const model = await tx.maturityModel.upsert({
      where: { frameworkId },
      create: { id: newId(), tenantId, frameworkId, name: json(norm.maturityModel.name)! },
      update: { name: json(norm.maturityModel.name)! },
      select: { id: true },
    });
    const levelIds = new Map<number, string>();
    for (const l of Object.values(norm.levels)) {
      const data = {
        name: json(l.name)!,
        description: optionalJson(l.description),
        textStatus: l.textStatus,
      };
      const row = await tx.maturityLevel.upsert({
        where: { modelId_level: { modelId: model.id, level: l.level } },
        create: { id: newId(), tenantId, modelId: model.id, level: l.level, ...data },
        update: data,
        select: { id: true },
      });
      levelIds.set(l.level, row.id);
    }
    for (const c of Object.values(norm.criteria)) {
      const data = {
        levelId: levelIds.get(c.level)!,
        controlId: c.controlCode ? controlIds.get(c.controlCode)! : null,
        text: json(c.text)!,
        textStatus: c.textStatus,
        evidenceTypes: c.evidenceTypes,
        sortOrder: c.sortOrder,
      };
      await tx.maturityCriterion.upsert({
        where: { modelId_code: { modelId: model.id, code: c.code } },
        create: { id: newId(), tenantId, modelId: model.id, code: c.code, ...data },
        update: data,
      });
    }
  }

  // Mappings: replace the set declared by the pack.
  const existing = await tx.controlMapping.findMany({
    where: { fromControl: { frameworkId } },
    select: { id: true, toRef: true, fromControl: { select: { code: true } } },
  });
  const wanted = new Set(Object.keys(norm.mappings));
  const stale = existing.filter((m) => !wanted.has(`${m.fromControl.code}->${m.toRef}`)).map((m) => m.id);
  if (stale.length > 0) await tx.controlMapping.deleteMany({ where: { id: { in: stale } } });
  const targets = await resolveTargets(
    tx,
    Object.values(norm.mappings).map((m) => m.toRef),
    tenantId,
  );
  for (const m of Object.values(norm.mappings)) {
    const fromControlId = controlIds.get(m.fromControlCode)!;
    const data = {
      relation: m.relation as never,
      strength: m.strength,
      toControlId: targets.get(m.toRef) ?? null,
      origin: "pack" as const,
    };
    await tx.controlMapping.upsert({
      where: { fromControlId_toRef: { fromControlId, toRef: m.toRef } },
      create: { id: newId(), tenantId, fromControlId, toRef: m.toRef, ...data },
      update: data,
    });
  }
}

/** Resolves "CODE:control" references to control ids in the latest visible version of each framework. */
async function resolveTargets(tx: Tx, refs: string[], tenantId: string | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const codes = [...new Set(refs.map((r) => r.slice(0, r.indexOf(":"))))];
  if (codes.length === 0) return out;
  const frameworks = await tx.framework.findMany({
    where: { code: { in: codes }, OR: [{ tenantId: null }, ...(tenantId ? [{ tenantId }] : [])] },
    orderBy: { createdAt: "desc" },
    select: { id: true, code: true, tenantId: true },
  });
  const latest = new Map<string, string>();
  for (const f of frameworks) {
    // A tenant's own version of a framework wins over the global one.
    if (!latest.has(f.code) || (f.tenantId && !frameworks.find((x) => x.id === latest.get(f.code))?.tenantId))
      latest.set(f.code, f.id);
  }
  const controls = await tx.control.findMany({
    where: { frameworkId: { in: [...latest.values()] } },
    select: { id: true, code: true, framework: { select: { code: true } } },
  });
  const byRef = new Map(controls.map((c) => [`${c.framework.code}:${c.code}`, c.id]));
  for (const ref of refs) {
    const id = byRef.get(ref);
    if (id) out.set(ref, id);
  }
  return out;
}

async function unresolvedTargets(
  tx: Tx,
  norm: NormalizedFramework,
  tenantId: string | null,
): Promise<string[]> {
  const refs = Object.values(norm.mappings)
    .map((m) => m.toRef)
    .filter(
      (r) => !r.startsWith(`${norm.framework.code}:`) || !(r.slice(r.indexOf(":") + 1) in norm.controls),
    );
  const resolved = await resolveTargets(tx, refs, tenantId);
  return [...new Set(refs.filter((r) => !resolved.has(r) && !r.startsWith(`${norm.framework.code}:`)))].sort(
    naturalCompare,
  );
}

/** Points every visible mapping that targets this framework code at the given version's controls. */
async function repointMappings(tx: Tx, code: string, frameworkId: string) {
  await tx.$executeRaw`
    UPDATE app.control_mapping m SET to_control_id = c.id
      FROM app.control c
     WHERE c.framework_id = ${frameworkId}::uuid AND m.to_ref = ${code} || ':' || c.code
       AND m.to_control_id IS DISTINCT FROM c.id`;
  await tx.$executeRaw`
    UPDATE app.control_mapping m SET to_control_id = NULL
     WHERE m.to_ref LIKE ${code} || ':%' AND m.to_control_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM app.control c WHERE c.framework_id = ${frameworkId}::uuid AND m.to_ref = ${code} || ':' || c.code)`;
}

/** Reads a stored framework version back into the normalized form, for diffs. */
export async function loadNormalized(tx: Tx, frameworkId: string): Promise<NormalizedFramework> {
  const f = await tx.framework.findUniqueOrThrow({ where: { id: frameworkId } });
  const [domains, controls, requirements, model, mappings] = await Promise.all([
    tx.frameworkDomain.findMany({ where: { frameworkId } }),
    tx.control.findMany({
      where: { frameworkId },
      include: { domain: { select: { code: true } }, parent: { select: { code: true } } },
    }),
    tx.controlRequirement.findMany({
      where: { frameworkId },
      include: { control: { select: { code: true } } },
    }),
    tx.maturityModel.findUnique({
      where: { frameworkId },
      include: {
        levels: true,
        criteria: { include: { level: { select: { level: true } }, control: { select: { code: true } } } },
      },
    }),
    tx.controlMapping.findMany({
      where: { fromControl: { frameworkId } },
      include: { fromControl: { select: { code: true } } },
    }),
  ]);
  const t = (v: unknown): Text => ({ ar: (v as Text | null)?.ar ?? "", en: (v as Text | null)?.en ?? "" });
  const tn = (v: unknown): Text | null => (v == null ? null : t(v));
  const norm: NormalizedFramework = {
    framework: {
      code: f.code,
      version: f.version,
      name: t(f.name),
      issuer: t(f.issuer),
      description: tn(f.description),
      status: f.status === "retired" ? "published" : f.status,
      isStub: f.isStub,
      effectiveDate: f.effectiveDate ? f.effectiveDate.toISOString().slice(0, 10) : null,
      sourceNote: f.sourceNote,
    },
    domains: {},
    controls: {},
    requirements: {},
    maturityModel: model ? { name: t(model.name) } : null,
    levels: {},
    criteria: {},
    mappings: {},
  };
  for (const d of domains)
    norm.domains[d.code] = {
      code: d.code,
      title: t(d.title),
      titleStatus: d.titleStatus,
      sortOrder: d.sortOrder,
    };
  for (const c of controls) {
    norm.controls[c.code] = {
      code: c.code,
      domainCode: c.domain.code,
      parentCode: c.parent?.code ?? null,
      title: t(c.title),
      titleStatus: c.titleStatus,
      principle: tn(c.principle),
      objective: tn(c.objective),
      textStatus: c.textStatus,
      sortOrder: c.sortOrder,
    };
  }
  for (const r of requirements) {
    norm.requirements[`${r.control.code}#${r.code}`] = {
      controlCode: r.control.code,
      code: r.code,
      type: r.type,
      text: t(r.text),
      textStatus: r.textStatus,
      evidenceHints: r.evidenceHints,
      sortOrder: r.sortOrder,
    };
  }
  for (const l of model?.levels ?? []) {
    norm.levels[String(l.level)] = {
      level: l.level,
      name: t(l.name),
      description: tn(l.description),
      textStatus: l.textStatus,
    };
  }
  for (const c of model?.criteria ?? []) {
    norm.criteria[c.code] = {
      code: c.code,
      level: c.level.level,
      controlCode: c.control?.code ?? null,
      text: t(c.text),
      textStatus: c.textStatus,
      evidenceTypes: c.evidenceTypes,
      sortOrder: c.sortOrder,
    };
  }
  for (const m of mappings) {
    norm.mappings[`${m.fromControl.code}->${m.toRef}`] = {
      fromControlCode: m.fromControl.code,
      toRef: m.toRef,
      relation: m.relation,
      strength: m.strength,
    };
  }
  return norm;
}
