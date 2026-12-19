import type { LocalizedText, RequiredEvidence, TaskPriority } from "@murshid/shared";

/**
 * Turning an approved roadmap into tasks (PLAN 3.1). Pure: the service loads the roadmap and the
 * maturity criteria, and writes what this plans.
 */

export interface PlanItem {
  id: string;
  title: LocalizedText;
  description: LocalizedText | null;
  controlIds: readonly string[];
  targetLevel: number;
  effortDays: number;
  dependsOnIds: readonly string[];
  requiredEvidence: readonly LocalizedText[];
  milestoneId: string;
  dueDate: Date;
  phaseStart: Date;
  /** 0 for the roadmap's first phase. */
  phaseIndex: number;
}

export interface PlanCriterion {
  id: string;
  level: number;
}

export interface PlannedTask {
  key: string;
  itemId: string;
  controlId: string;
  milestoneId: string;
  title: LocalizedText;
  description: LocalizedText | null;
  targetLevel: number;
  priority: TaskPriority;
  startDate: Date;
  dueDate: Date;
  estimateHours: number;
  requiredEvidence: RequiredEvidence[];
  dependsOnKeys: string[];
}

const GENERIC_EVIDENCE: LocalizedText = { ar: "دليل على تطبيق الضابط", en: "Evidence that the control operates" };
const DAY = 86_400_000;

/**
 * Required evidence for one control: the roadmap item's evidence list, keyed e1, e2, …, with the
 * maturity criteria up to the target level shared out among them in turn. Every criterion lands
 * on some item, so approving all of a task's evidence proves the target level.
 */
export function requiredEvidenceFor(
  evidence: readonly LocalizedText[],
  criteria: readonly PlanCriterion[],
  targetLevel: number,
): RequiredEvidence[] {
  const titles = evidence.length ? evidence : [GENERIC_EVIDENCE];
  const items: RequiredEvidence[] = titles.map((title, i) => ({ key: `e${i + 1}`, title: { ...title }, criterionIds: [] }));
  const relevant = criteria.filter((c) => c.level > 0 && c.level <= targetLevel);
  // Stable: criteria keep their given order within a level.
  const ordered = relevant.map((c, i) => ({ c, i })).sort((a, b) => a.c.level - b.c.level || a.i - b.i);
  ordered.forEach(({ c }, i) => items[i % items.length]!.criterionIds.push(c.id));
  return items;
}

/** Calendar days to set aside for `effortDays` working days (five-day week). */
export function calendarSpan(effortDays: number): number {
  return Math.max(1, Math.ceil((Math.max(effortDays, 1) * 7) / 5));
}

/**
 * One task per roadmap item and control. A task of item B depends on every task of each item B
 * depends on. Items' effort is split evenly between their controls.
 */
export function planTasks(
  items: readonly PlanItem[],
  criteriaOf: (controlId: string) => readonly PlanCriterion[],
): PlannedTask[] {
  const keysOf = new Map(items.map((item) => [item.id, item.controlIds.map((c) => `${item.id}:${c}`)]));
  return items.flatMap((item) => {
    const hours = Math.ceil((item.effortDays * 8) / Math.max(item.controlIds.length, 1));
    const earliest = new Date(item.dueDate.getTime() - calendarSpan(item.effortDays) * DAY);
    const startDate = earliest < item.phaseStart ? item.phaseStart : earliest;
    const dependsOnKeys = item.dependsOnIds.flatMap((d) => keysOf.get(d) ?? []);
    return item.controlIds.map((controlId) => ({
      key: `${item.id}:${controlId}`,
      itemId: item.id,
      controlId,
      milestoneId: item.milestoneId,
      title: { ...item.title },
      description: item.description ? { ...item.description } : null,
      targetLevel: item.targetLevel,
      priority: item.phaseIndex === 0 ? ("high" as const) : ("medium" as const),
      startDate: startDate > item.dueDate ? item.dueDate : startDate,
      dueDate: item.dueDate,
      estimateHours: hours,
      requiredEvidence: requiredEvidenceFor(item.requiredEvidence, criteriaOf(controlId), item.targetLevel),
      dependsOnKeys,
    }));
  });
}
