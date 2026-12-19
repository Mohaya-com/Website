/**
 * Pure planning logic (PLAN 2.8): roadmap draft checks, dependency order, dates, and quick-win
 * scoring. No database access; unit-tested in rank.test.ts.
 */

/** The AI rates effort 1–5; Murshid stores person-days. */
export const EFFORT_SCALE_DAYS: Record<number, number> = { 1: 2, 2: 5, 3: 10, 4: 20, 5: 40 };

export function effortDays(scale: number): number {
  return EFFORT_SCALE_DAYS[Math.min(5, Math.max(1, Math.round(scale)))]!;
}

export interface ControlGap {
  current: number | null;
  target: number;
}

/**
 * Maturity points a quick win gains: each control moves up at most one level, and never past
 * its target. An unassessed control counts as level 0, so formalising it is worth one level.
 */
export function quickWinImpact(controls: readonly ControlGap[]): number {
  return controls.reduce((sum, c) => {
    const current = c.current ?? 0;
    return sum + Math.max(0, Math.min(c.target, current + 1) - current);
  }, 0);
}

/** Impact per person-day, rounded to 3 decimals; higher is better. */
export function quickWinScore(impact: number, effort: number): number {
  if (effort <= 0) return 0;
  return Math.round((impact / effort) * 1000) / 1000;
}

export type Quadrant = "quick_win" | "major_project" | "fill_in" | "thankless";

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Places each item on the impact/effort 2×2 by splitting at the medians: high impact is at or
 * above the median impact; low effort is at or below the median effort.
 */
export function quadrants<T extends { impact: number; effort: number }>(items: readonly T[]): Array<T & { quadrant: Quadrant }> {
  const mi = median(items.map((i) => i.impact));
  const me = median(items.map((i) => i.effort));
  return items.map((i) => {
    const high = i.impact >= mi;
    const easy = i.effort <= me;
    const quadrant: Quadrant = high ? (easy ? "quick_win" : "major_project") : easy ? "fill_in" : "thankless";
    return { ...i, quadrant };
  });
}

/** Keys in an order where every item comes after the items it depends on; null on a cycle. */
export function dependencyOrder(items: ReadonlyArray<{ key: string; dependsOn: readonly string[] }>): string[] | null {
  const deps = new Map(items.map((i) => [i.key, i.dependsOn.filter((d) => d !== i.key)]));
  const order: string[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (key: string): boolean => {
    const s = state.get(key);
    if (s === "done") return true;
    if (s === "visiting") return false;
    state.set(key, "visiting");
    for (const d of deps.get(key) ?? []) if (deps.has(d) && !visit(d)) return false;
    state.set(key, "done");
    order.push(key);
    return true;
  };
  for (const i of items) if (!visit(i.key)) return null;
  return order;
}

/** Whole months from `start` to `end` (at least 1), counting a part month as a month. */
export function monthsBetween(start: Date, end: Date): number {
  const months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  return Math.max(1, months + (end.getUTCDate() >= start.getUTCDate() ? 0 : -1) + 1);
}

/** The first day of roadmap month `month` (1-based). */
export function monthStart(start: Date, month: number): Date {
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + month - 1, start.getUTCDate()));
}

/** The last day of roadmap month `month` (1-based). */
export function monthEnd(start: Date, month: number): Date {
  const next = monthStart(start, month + 1);
  return new Date(next.getTime() - 86_400_000);
}

export interface DraftShape {
  phases: ReadonlyArray<{
    startMonth: number;
    endMonth: number;
    milestones: ReadonlyArray<{ month: number; targetLevels: ReadonlyArray<{ controlCode: string }> }>;
    items: ReadonlyArray<{ key: string; controlCodes: readonly string[]; dependsOn: readonly string[] }>;
  }>;
  quickWins: ReadonlyArray<{ controlCodes: readonly string[] }>;
}

/**
 * Problems that make a generated draft unusable: unknown control codes, repeated or unknown item
 * keys, dependency cycles, and months outside the timeframe. Returned to the model gateway,
 * which logs the output as invalid and fails the run.
 */
export function draftProblems(draft: DraftShape, known: ReadonlySet<string>, months: number): string[] {
  const problems: string[] = [];
  const items = draft.phases.flatMap((p) => p.items);
  const codes = [
    ...items.flatMap((i) => i.controlCodes),
    ...draft.phases.flatMap((p) => p.milestones.flatMap((m) => m.targetLevels.map((t) => t.controlCode))),
    ...draft.quickWins.flatMap((q) => q.controlCodes),
  ];
  const unknown = [...new Set(codes.filter((c) => !known.has(c)))];
  if (unknown.length) problems.push(`Unknown control codes: ${unknown.join(", ")}`);

  const keys = items.map((i) => i.key);
  const repeated = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (repeated.length) problems.push(`Item keys repeat: ${repeated.join(", ")}`);
  const keySet = new Set(keys);
  const dangling = [...new Set(items.flatMap((i) => i.dependsOn).filter((d) => !keySet.has(d)))];
  if (dangling.length) problems.push(`Items depend on unknown keys: ${dangling.join(", ")}`);
  if (!repeated.length && dependencyOrder(items) === null) problems.push("Item dependencies form a cycle");

  draft.phases.forEach((p, n) => {
    if (p.startMonth > p.endMonth) problems.push(`Phase ${n + 1} ends before it starts`);
    if (p.endMonth > months) problems.push(`Phase ${n + 1} ends after month ${months}`);
    for (const m of p.milestones)
      if (m.month < p.startMonth || m.month > p.endMonth) problems.push(`A milestone of phase ${n + 1} falls outside the phase`);
  });
  if (!items.length) problems.push("The draft has no work items");
  return problems;
}

/** Controls below target that no item moves: the consultant should add work for them. */
export function uncoveredControls<T extends { code: string; current: number | null; target: number }>(
  controls: readonly T[],
  covered: ReadonlySet<string>,
): T[] {
  return controls.filter((c) => (c.current ?? 0) < c.target && !covered.has(c.code));
}
