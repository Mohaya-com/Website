/**
 * Maturity engine (docs/ARCHITECTURE.md §9): pure, deterministic functions. No database access,
 * so the same code serves live status, dashboards and (in Phase 5) simulation.
 */

export interface CriterionDef {
  id: string;
  level: number;
}

export interface EvidenceRecord {
  criterionId: string;
  status: "approved" | "submitted" | "rejected";
  /** null = does not expire. */
  expiresAt: Date | null;
}

/** A criterion is met when it has approved evidence that hasn't expired at `asOf`. */
export function criterionMet(criterionId: string, evidence: readonly EvidenceRecord[], asOf: Date): boolean {
  return evidence.some(
    (e) => e.criterionId === criterionId && e.status === "approved" && (e.expiresAt == null || e.expiresAt > asOf),
  );
}

/**
 * Cumulative level: the highest level L that has criteria, such that every criterion of every
 * level up to L is met. Levels without criteria neither raise nor block the result. Returns 0
 * when the first level with criteria is not met.
 */
export function cumulativeLevel(criteria: readonly CriterionDef[], isMet: (criterionId: string) => boolean): number {
  const levels = [...new Set(criteria.map((c) => c.level))].filter((l) => l > 0).sort((a, b) => a - b);
  let reached = 0;
  for (const level of levels) {
    if (!criteria.filter((c) => c.level === level).every((c) => isMet(c.id))) break;
    reached = level;
  }
  return reached;
}

export function evidenceBackedLevel(
  criteria: readonly CriterionDef[],
  evidence: readonly EvidenceRecord[],
  asOf: Date = new Date(),
): number {
  return cumulativeLevel(criteria, (id) => criterionMet(id, evidence, asOf));
}

export type EvidenceChangeMode = "auto" | "confirm";

/**
 * Live level of a control. The confirmed assessment is the baseline; in "auto" mode approved
 * evidence can raise it (evidence approval is itself a named human decision). Expired evidence
 * never lowers it below the assessed level: that shows as drift instead.
 */
export function liveLevel(
  assessed: number | null,
  evidenceBacked: number | null,
  mode: EvidenceChangeMode,
): number | null {
  if (mode === "confirm" || evidenceBacked == null) return assessed;
  if (assessed == null) return evidenceBacked > 0 ? evidenceBacked : null;
  return Math.max(assessed, evidenceBacked);
}

/** Assessed and evidence-backed levels disagree (the dashboard flags this). */
export function drift(assessed: number | null, evidenceBacked: number | null): "none" | "above" | "below" {
  if (assessed == null || evidenceBacked == null || assessed === evidenceBacked) return "none";
  return evidenceBacked > assessed ? "above" : "below";
}

export type Aggregation = "mean" | "min" | "weighted";

export interface ControlLevel {
  level: number | null;
  target: number | null;
  /** Used by "weighted"; defaults to 1. */
  weight?: number;
}

export interface AggregateResult {
  /** One decimal place; null when no control is assessed. */
  level: number | null;
  target: number | null;
  /** Share of controls with a target that are at or above it, 0–1. Unassessed controls count as below. */
  atTarget: number | null;
  assessed: number;
  total: number;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function aggregate(controls: readonly ControlLevel[], method: Aggregation = "mean"): AggregateResult {
  const assessed = controls.filter((c): c is ControlLevel & { level: number } => c.level != null);
  const targeted = controls.filter((c) => c.target != null);
  let level: number | null = null;
  if (assessed.length) {
    if (method === "min") level = Math.min(...assessed.map((c) => c.level));
    else if (method === "weighted") {
      const total = assessed.reduce((s, c) => s + (c.weight ?? 1), 0);
      level = total > 0 ? assessed.reduce((s, c) => s + c.level * (c.weight ?? 1), 0) / total : null;
    } else level = assessed.reduce((s, c) => s + c.level, 0) / assessed.length;
  }
  const target = targeted.length ? targeted.reduce((s, c) => s + c.target!, 0) / targeted.length : null;
  const atTarget = targeted.length
    ? targeted.filter((c) => c.level != null && c.level >= c.target!).length / targeted.length
    : null;
  return {
    level: level == null ? null : round1(level),
    target: target == null ? null : round1(target),
    atTarget: atTarget == null ? null : Math.round(atTarget * 1000) / 1000,
    assessed: assessed.length,
    total: controls.length,
  };
}

/** Gap to target, never negative; null when either side is unknown. */
export function gapToTarget(level: number | null, target: number | null): number | null {
  if (level == null || target == null) return null;
  return Math.max(0, target - level);
}
