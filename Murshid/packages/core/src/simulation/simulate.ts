import { aggregate, cumulativeLevel, liveLevel, type Aggregation, type EvidenceChangeMode } from "../assessment";
import { topologicalOrder, type Edge } from "../tasks";
import { addMonthsToDate, isoDate } from "./dates";

/**
 * What-if simulator (PLAN 5.6, docs/ARCHITECTURE.md §9): pure functions over a copy of the
 * state. Nothing here reads or writes the database. Maturity projections call the same engine
 * functions as live status (cumulativeLevel, liveLevel, aggregate), so a simulated level is what
 * the engine would compute if the evidence existed.
 */

export interface SimControl {
  controlId: string;
  code: string;
  domainId: string;
  assessed: number | null;
  target: number;
  weight: number;
  criteria: Array<{ id: string; level: number }>;
  /** Criteria met today by approved, unexpired evidence. */
  met: string[];
}

export interface SimTask {
  id: string;
  number: number;
  controlId: string | null;
  /** Criteria the task's required evidence covers. */
  criterionIds: string[];
  status: string;
  startDate: string | null;
  dueDate: string | null;
  milestoneId: string | null;
}

export interface LevelChange {
  id: string;
  before: number | null;
  after: number | null;
}

export interface MaturityProjection {
  controls: Array<LevelChange & { code: string; target: number }>;
  domains: LevelChange[];
  framework: LevelChange & { atTargetBefore: number | null; atTargetAfter: number | null };
}

function levelsOf(controls: readonly SimControl[], extraMet: ReadonlySet<string>, mode: EvidenceChangeMode) {
  return controls.map((c) => {
    const met = new Set(c.met);
    const backed = cumulativeLevel(c.criteria, (id) => met.has(id) || extraMet.has(`${c.controlId}:${id}`));
    return { c, level: liveLevel(c.assessed, backed, mode) };
  });
}

/**
 * Maturity if the given tasks are completed and their required evidence is approved. A task
 * counts for the criteria its required evidence names, on its own control.
 */
export function projectCompletion(
  controls: readonly SimControl[],
  completed: readonly SimTask[],
  options: { mode: EvidenceChangeMode; method: Aggregation },
): MaturityProjection {
  const extra = new Set(completed.flatMap((t) => (t.controlId ? t.criterionIds.map((k) => `${t.controlId}:${k}`) : [])));
  const before = levelsOf(controls, new Set(), options.mode);
  const after = levelsOf(controls, extra, options.mode);
  const toLevels = (rows: typeof before) => rows.map((r) => ({ level: r.level, target: r.c.target, weight: r.c.weight }));
  const domainIds = [...new Set(controls.map((c) => c.domainId))];
  const domains = domainIds.map((d) => {
    const b = aggregate(toLevels(before.filter((r) => r.c.domainId === d)), options.method);
    const a = aggregate(toLevels(after.filter((r) => r.c.domainId === d)), options.method);
    return { id: d, before: b.level, after: a.level };
  });
  const fb = aggregate(toLevels(before), options.method);
  const fa = aggregate(toLevels(after), options.method);
  return {
    controls: controls
      .map((c, i) => ({ id: c.controlId, code: c.code, target: c.target, before: before[i]!.level, after: after[i]!.level }))
      .filter((c) => c.before !== c.after),
    domains: domains.filter((d) => d.before !== d.after),
    framework: { id: "framework", before: fb.level, after: fa.level, atTargetBefore: fb.atTarget, atTargetAfter: fa.atTarget },
  };
}

export interface ShiftedTask {
  id: string;
  number: number;
  oldDue: string;
  newDue: string;
  shiftDays: number;
  /** "slipped": the team's own task; "dependency": pushed by a slipped prerequisite. */
  cause: "slipped" | "dependency";
}

const DAY = 86_400_000;
const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const days = (a: string, b: string) => Math.round((toTime(b) - toTime(a)) / DAY);
const addDays = (d: string, n: number) => isoDate(new Date(toTime(d) + n * DAY));

const isOpen = (t: SimTask) => t.status !== "done" && t.status !== "cancelled";

/**
 * Delays the given tasks by `months` and pushes their dependents (finish-to-start). A dependent
 * moves only by the delay its slack cannot absorb: new prerequisite due − max(old prerequisite
 * due, dependent start − 1 day). Done and cancelled tasks never move. A slipped task already
 * overdue on `today` moves `months` from today: open work can't finish in the past. Returns new
 * due dates for every task that moved.
 */
export function applySlip(
  tasks: readonly SimTask[],
  edges: readonly Edge[],
  slipped: ReadonlySet<string>,
  months: number,
  today?: string,
): Map<string, ShiftedTask> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const shifted = new Map<string, ShiftedTask>();
  const prereqs = new Map<string, string[]>();
  for (const e of edges) prereqs.set(e.taskId, [...(prereqs.get(e.taskId) ?? []), e.dependsOnId]);
  for (const id of topologicalOrder(tasks.map((t) => t.id), edges)) {
    const t = byId.get(id)!;
    if (!isOpen(t) || !t.dueDate) continue;
    let newDue = t.dueDate;
    let cause: ShiftedTask["cause"] | null = null;
    if (slipped.has(id) && months > 0) {
      newDue = addMonthsToDate(today && t.dueDate < today ? today : t.dueDate, months);
      cause = "slipped";
    }
    const start = t.startDate ?? t.dueDate;
    for (const p of prereqs.get(id) ?? []) {
      const moved = shifted.get(p);
      if (!moved) continue;
      const slack = toTime(moved.oldDue) > toTime(addDays(start, -1)) ? moved.oldDue : addDays(start, -1);
      const push = days(slack, moved.newDue);
      if (push > 0 && toTime(addDays(t.dueDate, push)) > toTime(newDue)) {
        newDue = addDays(t.dueDate, push);
        cause ??= "dependency";
      }
    }
    if (cause && newDue !== t.dueDate) {
      shifted.set(id, { id, number: t.number, oldDue: t.dueDate, newDue, shiftDays: days(t.dueDate, newDue), cause });
    }
  }
  return shifted;
}

export interface MilestoneRef {
  id: string;
  dueDate: string;
}

export interface MilestoneImpact {
  id: string;
  dueDate: string;
  before: string | null;
  after: string | null;
  /** True when the slip makes the milestone late (it was on time before). */
  newlyLate: boolean;
}

/** Latest open-task due date per milestone, before and after the slip. */
export function milestoneImpact(milestones: readonly MilestoneRef[], tasks: readonly SimTask[], shifted: ReadonlyMap<string, ShiftedTask>): MilestoneImpact[] {
  return milestones.map((m) => {
    const mine = tasks.filter((t) => t.milestoneId === m.id && isOpen(t) && t.dueDate);
    const latest = (pick: (t: SimTask) => string) => (mine.length ? mine.map(pick).sort().at(-1)! : null);
    const before = latest((t) => t.dueDate!);
    const after = latest((t) => shifted.get(t.id)?.newDue ?? t.dueDate!);
    const late = (d: string | null) => d != null && toTime(d) > toTime(m.dueDate);
    return { id: m.id, dueDate: m.dueDate, before, after, newlyLate: !late(before) && late(after) };
  });
}

/** Open tasks finishing on or before the deadline, under the given due dates. */
export function finishedBy(tasks: readonly SimTask[], deadline: string, shifted?: ReadonlyMap<string, ShiftedTask>): SimTask[] {
  return tasks.filter((t) => {
    if (!isOpen(t) || !t.dueDate) return false;
    const d = shifted?.get(t.id)?.newDue ?? t.dueDate;
    return toTime(d) <= toTime(deadline);
  });
}
