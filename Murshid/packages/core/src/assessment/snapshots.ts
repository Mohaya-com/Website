import type { Tx } from "@murshid/db";
import { newId, type TenantSettings } from "@murshid/shared";
import type { RequestContext } from "../context";
import { aggregate, liveLevel, type ControlLevel } from "./scoring";

export interface LiveControl {
  controlId: string;
  code: string;
  domainId: string;
  frameworkCode: string;
  assessedLevel: number | null;
  evidenceBackedLevel: number | null;
  level: number | null;
  target: number;
  ownerId: string | null;
  departmentId: string | null;
  changedAt: Date | null;
}

/** Live level and target of every control of a framework, from ControlStatus. */
export async function liveControls(tx: Tx, settings: TenantSettings, frameworkId: string): Promise<LiveControl[]> {
  const controls = await tx.control.findMany({
    where: { frameworkId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, code: true, domainId: true, framework: { select: { code: true } } },
  });
  const statuses = await tx.controlStatus.findMany({ where: { frameworkId } });
  const byControl = new Map(statuses.map((s) => [s.controlId, s]));
  return controls.map((c) => {
    const s = byControl.get(c.id);
    return {
      controlId: c.id,
      code: c.code,
      domainId: c.domainId,
      frameworkCode: c.framework.code,
      assessedLevel: s?.assessedLevel ?? null,
      evidenceBackedLevel: s?.evidenceBackedLevel ?? null,
      level: liveLevel(s?.assessedLevel ?? null, s?.evidenceBackedLevel ?? null, settings.maturity.evidenceChanges),
      target: s?.targetLevel ?? settings.maturity.defaultTarget,
      ownerId: s?.ownerId ?? null,
      departmentId: s?.departmentId ?? null,
      changedAt: s?.changedAt ?? null,
    };
  });
}

export function toControlLevels(controls: LiveControl[], settings: TenantSettings): ControlLevel[] {
  return controls.map((c) => ({
    level: c.level,
    target: c.target,
    weight: settings.maturity.weights[`${c.frameworkCode}:${c.code}`] ?? 1,
  }));
}

/**
 * Writes maturity snapshots (the "actual" curve): the given controls, their domains and the
 * framework. Called on every confirmed change, and nightly by the worker.
 */
export async function writeSnapshots(
  tx: Tx,
  ctx: Pick<RequestContext, "tenantId" | "settings">,
  frameworkId: string,
  source: "assessment" | "evidence" | "nightly",
  options: { controlIds?: string[] } = {},
): Promise<number> {
  const all = await liveControls(tx, ctx.settings, frameworkId);
  const method = ctx.settings.maturity.aggregation;
  const takenAt = new Date();
  const changed = options.controlIds ? all.filter((c) => options.controlIds!.includes(c.controlId)) : all;
  const domainIds = [...new Set(changed.map((c) => c.domainId))];
  const rows = [
    ...changed.map((c) => ({
      scope: "control" as const,
      scopeId: c.controlId,
      level: c.level,
      target: c.target,
      atTarget: c.level == null ? 0 : c.level >= c.target ? 1 : 0,
    })),
    ...domainIds.map((d) => {
      const agg = aggregate(toControlLevels(all.filter((c) => c.domainId === d), ctx.settings), method);
      return { scope: "domain" as const, scopeId: d, level: agg.level, target: agg.target, atTarget: agg.atTarget };
    }),
    (() => {
      const agg = aggregate(toControlLevels(all, ctx.settings), method);
      return { scope: "framework" as const, scopeId: frameworkId, level: agg.level, target: agg.target, atTarget: agg.atTarget };
    })(),
  ];
  await tx.maturitySnapshot.createMany({
    data: rows.map((r) => ({ id: newId(), tenantId: ctx.tenantId, frameworkId, source, takenAt, ...r })),
  });
  return rows.length;
}
