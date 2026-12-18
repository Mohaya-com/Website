import type { ImportMode } from "./importer";
import type { LocalizedText } from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError } from "../errors";
import { naturalCompare, type Status } from "./normalize";

export interface FrameworkSummary {
  id: string;
  code: string;
  version: string;
  name: LocalizedText;
  issuer: LocalizedText;
  status: "draft" | "published" | "retired";
  isStub: boolean;
  scope: "global" | "tenant";
  domainCount: number;
  controlCount: number;
  /** Controls whose title still awaits the official text. */
  pendingTitles: number;
  importedAt: Date;
}

export async function listFrameworks(
  ctx: RequestContext,
  options: { includeRetired?: boolean } = {},
): Promise<FrameworkSummary[]> {
  requirePermission(ctx, "framework:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.framework.findMany({
      where: options.includeRetired ? {} : { status: { not: "retired" } },
      include: { _count: { select: { domains: true, controls: true } } },
    });
    const pending = await tx.control.groupBy({
      by: ["frameworkId"],
      where: { frameworkId: { in: rows.map((r) => r.id) }, titleStatus: "pending" },
      _count: { _all: true },
    });
    const pendingBy = new Map(pending.map((p) => [p.frameworkId, p._count._all]));
    return rows
      .map((f) => ({
        id: f.id,
        code: f.code,
        version: f.version,
        name: f.name as LocalizedText,
        issuer: f.issuer as LocalizedText,
        status: f.status,
        isStub: f.isStub,
        scope: f.tenantId ? ("tenant" as const) : ("global" as const),
        domainCount: f._count.domains,
        controlCount: f._count.controls,
        pendingTitles: pendingBy.get(f.id) ?? 0,
        importedAt: f.importedAt,
      }))
      .sort(
        (a, b) =>
          Number(a.isStub) - Number(b.isStub) ||
          a.code.localeCompare(b.code) ||
          naturalCompare(b.version, a.version),
      );
  });
}

export interface ControlNode {
  id: string;
  code: string;
  title: LocalizedText;
  titleStatus: Status;
  principle: LocalizedText | null;
  objective: LocalizedText | null;
  textStatus: Status;
  requirements: Array<{
    id: string;
    code: string;
    type: string;
    text: LocalizedText;
    textStatus: Status;
    evidenceHints: string[];
  }>;
  mappings: Array<{ toRef: string; relation: string; resolved: boolean }>;
  children: ControlNode[];
}

export interface FrameworkTree {
  framework: FrameworkSummary & {
    description: LocalizedText | null;
    sourceNote: string | null;
    effectiveDate: Date | null;
  };
  levels: Array<{
    level: number;
    name: LocalizedText;
    description: LocalizedText | null;
    textStatus: Status;
  }>;
  criteria: Array<{
    code: string;
    level: number;
    controlCode: string | null;
    text: LocalizedText;
    textStatus: Status;
    evidenceTypes: string[];
  }>;
  domains: Array<{
    id: string;
    code: string;
    title: LocalizedText;
    titleStatus: Status;
    controls: ControlNode[];
  }>;
}

export async function getFrameworkTree(ctx: RequestContext, frameworkId: string): Promise<FrameworkTree> {
  requirePermission(ctx, "framework:read", { frameworkId });
  return withContext(ctx, async (tx) => {
    const f = await tx.framework.findUnique({
      where: { id: frameworkId },
      include: { _count: { select: { domains: true, controls: true } } },
    });
    if (!f) throw new NotFoundError("Framework");
    const [domains, controls, requirements, mappings, model] = await Promise.all([
      tx.frameworkDomain.findMany({ where: { frameworkId }, orderBy: { sortOrder: "asc" } }),
      tx.control.findMany({ where: { frameworkId }, orderBy: { sortOrder: "asc" } }),
      tx.controlRequirement.findMany({ where: { frameworkId }, orderBy: { sortOrder: "asc" } }),
      tx.controlMapping.findMany({
        where: { fromControl: { frameworkId } },
        select: { fromControlId: true, toRef: true, relation: true, toControlId: true },
      }),
      tx.maturityModel.findUnique({
        where: { frameworkId },
        include: {
          levels: { orderBy: { level: "asc" } },
          criteria: {
            orderBy: { sortOrder: "asc" },
            include: { level: { select: { level: true } }, control: { select: { code: true } } },
          },
        },
      }),
    ]);
    const nodes = new Map<string, ControlNode & { parentId: string | null; domainId: string }>();
    for (const c of controls) {
      nodes.set(c.id, {
        id: c.id,
        code: c.code,
        title: c.title as LocalizedText,
        titleStatus: c.titleStatus,
        principle: (c.principle as LocalizedText | null) ?? null,
        objective: (c.objective as LocalizedText | null) ?? null,
        textStatus: c.textStatus,
        requirements: [],
        mappings: [],
        children: [],
        parentId: c.parentId,
        domainId: c.domainId,
      });
    }
    for (const r of requirements) {
      nodes.get(r.controlId)?.requirements.push({
        id: r.id,
        code: r.code,
        type: r.type,
        text: r.text as LocalizedText,
        textStatus: r.textStatus,
        evidenceHints: r.evidenceHints,
      });
    }
    for (const m of mappings)
      nodes
        .get(m.fromControlId)
        ?.mappings.push({ toRef: m.toRef, relation: m.relation, resolved: m.toControlId !== null });
    const roots = new Map<string, ControlNode[]>();
    for (const n of nodes.values()) {
      const parent = n.parentId ? nodes.get(n.parentId) : undefined;
      if (parent) parent.children.push(n);
      else roots.set(n.domainId, [...(roots.get(n.domainId) ?? []), n]);
    }
    const strip = (n: ControlNode & { parentId?: unknown; domainId?: unknown }): ControlNode => {
      const { parentId: _p, domainId: _d, ...rest } = n;
      return { ...rest, children: n.children.map(strip) };
    };
    const pendingTitles = controls.filter((c) => c.titleStatus === "pending").length;
    return {
      framework: {
        id: f.id,
        code: f.code,
        version: f.version,
        name: f.name as LocalizedText,
        issuer: f.issuer as LocalizedText,
        description: (f.description as LocalizedText | null) ?? null,
        status: f.status,
        isStub: f.isStub,
        scope: f.tenantId ? "tenant" : "global",
        domainCount: f._count.domains,
        controlCount: f._count.controls,
        pendingTitles,
        importedAt: f.importedAt,
        sourceNote: f.sourceNote,
        effectiveDate: f.effectiveDate,
      },
      levels: (model?.levels ?? []).map((l) => ({
        level: l.level,
        name: l.name as LocalizedText,
        description: (l.description as LocalizedText | null) ?? null,
        textStatus: l.textStatus,
      })),
      criteria: (model?.criteria ?? []).map((c) => ({
        code: c.code,
        level: c.level.level,
        controlCode: c.control?.code ?? null,
        text: c.text as LocalizedText,
        textStatus: c.textStatus,
        evidenceTypes: c.evidenceTypes,
      })),
      domains: domains.map((d) => ({
        id: d.id,
        code: d.code,
        title: d.title as LocalizedText,
        titleStatus: d.titleStatus,
        controls: (roots.get(d.id) ?? []).map(strip),
      })),
    };
  });
}

export interface FrameworkImportRow {
  id: string;
  createdAt: Date;
  fileName: string;
  code: string;
  version: string;
  dryRun: boolean;
  mode: ImportMode;
  added: number;
  changed: number;
  removed: number;
  importedById: string | null;
}

/** Recent tenant pack imports (dry runs included), newest first. */
export async function listFrameworkImports(ctx: RequestContext, limit = 50): Promise<FrameworkImportRow[]> {
  requirePermission(ctx, "framework:import");
  const rows = await withContext(ctx, (tx) =>
    tx.frameworkImport.findMany({
      where: { tenantId: ctx.tenantId },
      orderBy: { createdAt: "desc" },
      take: Math.min(limit, 200),
    }),
  );
  return rows.map((r) => {
    const diff = (r.diff ?? {}) as {
      mode?: ImportMode;
      added?: unknown[];
      changed?: unknown[];
      removed?: unknown[];
    };
    return {
      id: r.id,
      createdAt: r.createdAt,
      fileName: r.fileName,
      code: r.code,
      version: r.version,
      dryRun: r.dryRun,
      mode: diff.mode ?? "unchanged",
      added: diff.added?.length ?? 0,
      changed: diff.changed?.length ?? 0,
      removed: diff.removed?.length ?? 0,
      importedById: r.importedById,
    };
  });
}
