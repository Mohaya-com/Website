import { aggregate, type Aggregation } from "../assessment";

/**
 * Planned versus actual maturity (PLAN 5.1). The plan is the approved roadmap: each control
 * starts at its level when the roadmap was approved, and steps up to the level each milestone
 * sets for it on the milestone's date. The planned framework level at a date is the tenant's
 * aggregation of those planned control levels; between two points the line is straight.
 */

export interface PlanControl {
  controlId: string;
  /** Level when the roadmap was approved; null when not assessed then. */
  baseline: number | null;
  target: number;
  weight?: number;
}

export interface PlanMilestone {
  dueDate: string;
  /** { [controlId]: level } */
  targetLevels: Record<string, number>;
}

export interface CurvePoint {
  date: string;
  level: number | null;
}

export function plannedCurve(controls: readonly PlanControl[], milestones: readonly PlanMilestone[], start: string, method: Aggregation): CurvePoint[] {
  const planned = new Map(controls.map((c) => [c.controlId, c.baseline]));
  const at = (date: string): CurvePoint => ({
    date,
    level: aggregate(
      controls.map((c) => ({ level: planned.get(c.controlId) ?? null, target: c.target, weight: c.weight })),
      method,
    ).level,
  });
  const points = [at(start)];
  const ordered = [...milestones].filter((m) => m.dueDate > start).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  for (const m of ordered) {
    const levels = Object.entries(m.targetLevels);
    if (!levels.length) continue;
    for (const [controlId, level] of levels) {
      if (!planned.has(controlId)) continue;
      const before = planned.get(controlId);
      planned.set(controlId, before == null ? level : Math.max(before, level));
    }
    points.push(at(m.dueDate));
  }
  return points;
}

const DAY = 86_400_000;
const time = (d: string) => new Date(`${d}T00:00:00Z`).getTime();

/** The planned level on a date: linear between points, flat before the first and after the last. */
export function levelOn(points: readonly CurvePoint[], date: string): number | null {
  if (!points.length) return null;
  if (date <= points[0]!.date) return points[0]!.level;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (date > b.date) continue;
    if (a.level == null || b.level == null) return b.level ?? a.level;
    const span = (time(b.date) - time(a.date)) / DAY;
    const done = (time(date) - time(a.date)) / DAY;
    return Math.round((a.level + ((b.level - a.level) * done) / span) * 100) / 100;
  }
  return points[points.length - 1]!.level;
}

/** Actual is behind plan by more than this many levels: "behind"; ahead by as much: "ahead". */
export const PLAN_TOLERANCE = 0.1;

export function planStatus(planned: number | null, actual: number | null): "ahead" | "on_track" | "behind" | "unknown" {
  if (planned == null || actual == null) return "unknown";
  const diff = actual - planned;
  if (diff < -PLAN_TOLERANCE) return "behind";
  if (diff > PLAN_TOLERANCE) return "ahead";
  return "on_track";
}
