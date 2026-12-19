import type { LocalizedText } from "@murshid/shared";
import { membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError } from "../errors";
import { aggregate, drift, gapToTarget, type AggregateResult } from "./scoring";
import { liveControls, toControlLevels } from "./snapshots";

/**
 * Heat map (PLAN 2.6): current versus target by control, domain and framework, filtered by
 * owning department or owner, with drill-down to one control.
 */

export interface HeatmapCell {
  controlId: string;
  code: string;
  title: LocalizedText;
  level: number | null;
  assessedLevel: number | null;
  evidenceBackedLevel: number | null;
  target: number;
  gap: number | null;
  drift: "none" | "above" | "below";
  ownerId: string | null;
  ownerName: string | null;
  departmentId: string | null;
}

export interface HeatmapDomain {
  id: string;
  code: string;
  title: LocalizedText;
  aggregate: AggregateResult;
  controls: HeatmapCell[];
}

export interface Heatmap {
  framework: { id: string; code: string; name: LocalizedText };
  aggregation: "mean" | "min" | "weighted";
  overall: AggregateResult;
  domains: HeatmapDomain[];
  filters: {
    departments: Array<{ id: string; name: LocalizedText }>;
    owners: Array<{ id: string; name: string }>;
  };
}

export interface HeatmapFilter {
  departmentId?: string | null;
  ownerId?: string | null;
}

export async function maturityHeatmap(ctx: RequestContext, frameworkId: string, filter: HeatmapFilter = {}): Promise<Heatmap> {
  requirePermission(ctx, "assessment:read");
  return withContext(ctx, async (tx) => {
    const framework = await tx.framework.findUnique({
      where: { id: frameworkId },
      include: {
        domains: { orderBy: { sortOrder: "asc" } },
        controls: { select: { id: true, title: true } },
      },
    });
    if (!framework) throw new NotFoundError("Framework");
    const live = await liveControls(tx, ctx.settings, frameworkId);
    const titles = new Map(framework.controls.map((c) => [c.id, c.title as LocalizedText]));
    const names = await membershipNames(tx, live.map((c) => c.ownerId));
    const departmentIds = [...new Set(live.map((c) => c.departmentId).filter((d): d is string => !!d))];
    const departments = departmentIds.length
      ? await tx.department.findMany({ where: { id: { in: departmentIds } }, select: { id: true, name: true } })
      : [];
    const visible = live.filter(
      (c) =>
        (!filter.departmentId || c.departmentId === filter.departmentId) &&
        (!filter.ownerId || c.ownerId === filter.ownerId),
    );
    const method = ctx.settings.maturity.aggregation;
    const domains = framework.domains
      .map((d) => {
        const controls = visible.filter((c) => c.domainId === d.id);
        return {
          id: d.id,
          code: d.code,
          title: d.title as LocalizedText,
          aggregate: aggregate(toControlLevels(controls, ctx.settings), method),
          controls: controls.map((c) => ({
            controlId: c.controlId,
            code: c.code,
            title: titles.get(c.controlId) ?? { ar: "", en: "" },
            level: c.level,
            assessedLevel: c.assessedLevel,
            evidenceBackedLevel: c.evidenceBackedLevel,
            target: c.target,
            gap: gapToTarget(c.level, c.target),
            drift: drift(c.assessedLevel, c.evidenceBackedLevel),
            ownerId: c.ownerId,
            ownerName: c.ownerId ? (names.get(c.ownerId) ?? null) : null,
            departmentId: c.departmentId,
          })),
        };
      })
      .filter((d) => d.controls.length > 0);
    return {
      framework: { id: framework.id, code: framework.code, name: framework.name as LocalizedText },
      aggregation: method,
      overall: aggregate(toControlLevels(visible, ctx.settings), method),
      domains,
      filters: {
        departments: departments.map((d) => ({ id: d.id, name: d.name as LocalizedText })),
        owners: [...names.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      },
    };
  });
}

export interface ControlMaturity {
  control: { id: string; code: string; title: LocalizedText; frameworkId: string; frameworkCode: string; domainCode: string; domainTitle: LocalizedText };
  level: number | null;
  assessedLevel: number | null;
  evidenceBackedLevel: number | null;
  target: number;
  drift: "none" | "above" | "below";
  ownerId: string | null;
  ownerName: string | null;
  latest: {
    assessmentId: string;
    controlAssessmentId: string;
    level: number | null;
    rationale: string | null;
    gaps: string[];
    confirmedBy: string | null;
    confirmedAt: Date | null;
  } | null;
  history: Array<{ takenAt: Date; level: number | null; target: number | null; source: string }>;
}

/** Drill-down: one control's live status, its latest confirmed assessment and its history. */
export async function controlMaturity(ctx: RequestContext, controlId: string): Promise<ControlMaturity> {
  requirePermission(ctx, "assessment:read");
  return withContext(ctx, async (tx) => {
    const control = await tx.control.findUnique({
      where: { id: controlId },
      include: { domain: true, framework: { select: { code: true } } },
    });
    if (!control) throw new NotFoundError("Control");
    const live = (await liveControls(tx, ctx.settings, control.frameworkId)).find((c) => c.controlId === controlId)!;
    const latest = await tx.controlAssessment.findFirst({
      where: { controlId, status: "confirmed" },
      orderBy: { confirmedAt: "desc" },
    });
    const names = await membershipNames(tx, [live.ownerId, latest?.confirmedById]);
    const history = await tx.maturitySnapshot.findMany({
      where: { scope: "control", scopeId: controlId },
      orderBy: { takenAt: "asc" },
      take: 200,
      select: { takenAt: true, level: true, target: true, source: true },
    });
    return {
      control: {
        id: control.id,
        code: control.code,
        title: control.title as LocalizedText,
        frameworkId: control.frameworkId,
        frameworkCode: control.framework.code,
        domainCode: control.domain.code,
        domainTitle: control.domain.title as LocalizedText,
      },
      level: live.level,
      assessedLevel: live.assessedLevel,
      evidenceBackedLevel: live.evidenceBackedLevel,
      target: live.target,
      drift: drift(live.assessedLevel, live.evidenceBackedLevel),
      ownerId: live.ownerId,
      ownerName: live.ownerId ? (names.get(live.ownerId) ?? null) : null,
      latest: latest
        ? {
            assessmentId: latest.assessmentId,
            controlAssessmentId: latest.id,
            level: latest.currentLevel,
            rationale: latest.rationale,
            gaps: latest.gaps,
            confirmedBy: latest.confirmedById ? (names.get(latest.confirmedById) ?? null) : null,
            confirmedAt: latest.confirmedAt,
          }
        : null,
      history,
    };
  });
}
