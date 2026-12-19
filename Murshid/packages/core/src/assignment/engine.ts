import { z } from "zod";

/**
 * Assignment engine (docs/ARCHITECTURE.md §12, PLAN 3.4). Pure and deterministic: the service
 * loads candidates and the task's needs, this ranks them and explains every number.
 *
 * 1. Hard filters remove people who cannot take the task: not allowed to execute it, its
 *    reviewer (segregation of duties), on leave for the task's window, or over the capacity cap
 *    once this task is added.
 * 2. The rest are scored 0–100 on weighted components, each 0–1: skills, certifications,
 *    organisational fit, workload headroom, on-time record and continuity with the control.
 * 3. Ties break on lower load, then better on-time record, then name, then id.
 */

export const ASSIGNMENT_COMPONENTS = ["skill", "certification", "fit", "workload", "onTime", "continuity"] as const;
export type AssignmentComponent = (typeof ASSIGNMENT_COMPONENTS)[number];
export type AssignmentWeights = Record<AssignmentComponent, number>;

export interface AssignmentPolicy {
  weights: AssignmentWeights;
  /** Highest load index allowed after the assignment (1 = fully booked). */
  capacityCap: number;
  /** Weeks of capacity the open work is measured against. */
  horizonWeeks: number;
}

/** Prior for the on-time rate: four tasks at 80 %, so one late task does not sink a newcomer. */
export const ON_TIME_PRIOR = { tasks: 4, rate: 0.8 } as const;
/** Hours assumed for a task without an estimate. */
export const DEFAULT_TASK_HOURS = 8;

export const AvailabilitySchema = z.array(
  z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    kind: z.enum(["leave", "training", "secondment"]).default("leave"),
  }),
);
export type Availability = z.infer<typeof AvailabilitySchema>;

export function parseAvailability(value: unknown): Availability {
  const parsed = AvailabilitySchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

export const RequiredSkillsSchema = z.array(z.object({ key: z.string(), level: z.number().int().min(1).max(5) }));
export type RequiredSkill = z.infer<typeof RequiredSkillsSchema>[number];

export function parseRequiredSkills(value: unknown): RequiredSkill[] {
  const parsed = RequiredSkillsSchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

export interface TaskNeeds {
  requiredSkills: readonly RequiredSkill[];
  certifications: readonly string[];
  departmentId: string | null;
  domainId: string | null;
  controlId: string | null;
  estimateHours: number | null;
  reviewerId: string | null;
  /** The task's window, for leave checks (ISO dates). */
  startDate: string | null;
  dueDate: string | null;
}

export interface CandidateFacts {
  membershipId: string;
  name: string;
  /** Holds task:execute in the task's scope. */
  canExecute: boolean;
  departmentId: string | null;
  /** Domains the person works in: scoped roles and completed tasks. */
  domainIds: readonly string[];
  skills: Readonly<Record<string, number>>;
  /** Valid (unexpired) certification codes. */
  certifications: readonly string[];
  capacityHoursPerWeek: number;
  /** Estimated hours of open work already on their plate. */
  openHours: number;
  /** Completed tasks with a due date, and how many of them were on time. */
  completed: number;
  onTime: number;
  /** Has worked on this control before. */
  knowsControl: boolean;
  availability: Availability;
}

export type ExclusionReason = "no_permission" | "is_reviewer" | "on_leave" | "over_capacity";

/** Reasons a decision-maker with assign_override may set aside; the others are absolute. */
export const OVERRIDABLE_EXCLUSIONS: readonly ExclusionReason[] = ["on_leave", "over_capacity"];

export interface Breakdown {
  /** Component value 0–1. */
  value: number;
  /** Points it contributes to the 0–100 score. */
  points: number;
}

export interface ScoredCandidate {
  membershipId: string;
  name: string;
  score: number;
  breakdown: Record<AssignmentComponent, Breakdown>;
  loadBefore: number;
  loadAfter: number;
  onTimeRate: number;
  /** Plain explanations, e.g. "skill:incident_management:4/3". */
  reasons: string[];
}

export interface ExcludedCandidate {
  membershipId: string;
  name: string;
  reasons: ExclusionReason[];
  loadAfter: number;
}

export interface Ranking {
  ranked: ScoredCandidate[];
  excluded: ExcludedCandidate[];
}

const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export function loadIndex(openHours: number, capacityHoursPerWeek: number, horizonWeeks: number): number {
  const capacity = Math.max(capacityHoursPerWeek, 1) * Math.max(horizonWeeks, 1);
  return openHours / capacity;
}

export function smoothedOnTime(completed: number, onTime: number): number {
  return (onTime + ON_TIME_PRIOR.tasks * ON_TIME_PRIOR.rate) / (completed + ON_TIME_PRIOR.tasks);
}

/** Whether an absence overlaps [start, due] (a task without dates is checked against today only). */
export function onLeave(availability: Availability, start: string | null, due: string | null, today: string): boolean {
  const from = start ?? today;
  const to = due ?? from;
  return availability.some((a) => a.from <= to && a.to >= (from < today ? today : from));
}

export function skillMatch(required: readonly RequiredSkill[], skills: Readonly<Record<string, number>>): number {
  if (!required.length) return 1;
  return required.reduce((sum, r) => sum + Math.min((skills[r.key] ?? 0) / r.level, 1), 0) / required.length;
}

export function certificationMatch(required: readonly string[], held: readonly string[]): number {
  if (!required.length) return 1;
  return required.filter((c) => held.includes(c)).length / required.length;
}

export function rankCandidates(
  needs: TaskNeeds,
  candidates: readonly CandidateFacts[],
  policy: AssignmentPolicy,
  today: string,
): Ranking {
  const hours = needs.estimateHours ?? DEFAULT_TASK_HOURS;
  const totalWeight = ASSIGNMENT_COMPONENTS.reduce((s, k) => s + Math.max(policy.weights[k], 0), 0) || 1;
  const ranked: ScoredCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];

  for (const c of candidates) {
    const loadBefore = loadIndex(c.openHours, c.capacityHoursPerWeek, policy.horizonWeeks);
    const loadAfter = loadIndex(c.openHours + hours, c.capacityHoursPerWeek, policy.horizonWeeks);
    const reasons: ExclusionReason[] = [];
    if (!c.canExecute) reasons.push("no_permission");
    if (needs.reviewerId && c.membershipId === needs.reviewerId) reasons.push("is_reviewer");
    if (onLeave(c.availability, needs.startDate, needs.dueDate, today)) reasons.push("on_leave");
    if (loadAfter > policy.capacityCap) reasons.push("over_capacity");
    if (reasons.length) {
      excluded.push({ membershipId: c.membershipId, name: c.name, reasons, loadAfter: round(loadAfter) });
      continue;
    }

    const onTimeRate = smoothedOnTime(c.completed, c.onTime);
    const fit =
      (needs.departmentId && c.departmentId === needs.departmentId ? 0.5 : 0) +
      (needs.domainId && c.domainIds.includes(needs.domainId) ? 0.5 : 0);
    const values: Record<AssignmentComponent, number> = {
      skill: skillMatch(needs.requiredSkills, c.skills),
      certification: certificationMatch(needs.certifications, c.certifications),
      fit,
      workload: clamp(1 - loadAfter / policy.capacityCap),
      onTime: onTimeRate,
      continuity: c.knowsControl ? 1 : 0,
    };
    const breakdown = Object.fromEntries(
      ASSIGNMENT_COMPONENTS.map((k) => [
        k,
        { value: round(values[k]), points: round((Math.max(policy.weights[k], 0) / totalWeight) * values[k] * 100, 1) },
      ]),
    ) as Record<AssignmentComponent, Breakdown>;
    const score = round(
      ASSIGNMENT_COMPONENTS.reduce((s, k) => s + (Math.max(policy.weights[k], 0) / totalWeight) * values[k] * 100, 0),
      1,
    );
    ranked.push({
      membershipId: c.membershipId,
      name: c.name,
      score,
      breakdown,
      loadBefore: round(loadBefore),
      loadAfter: round(loadAfter),
      onTimeRate: round(onTimeRate),
      reasons: [
        ...needs.requiredSkills.map((r) => `skill:${r.key}:${c.skills[r.key] ?? 0}/${r.level}`),
        ...needs.certifications.map((code) => `cert:${code}:${c.certifications.includes(code) ? "yes" : "no"}`),
        ...(needs.departmentId && c.departmentId === needs.departmentId ? ["fit:department"] : []),
        ...(needs.domainId && c.domainIds.includes(needs.domainId) ? ["fit:domain"] : []),
        ...(c.knowsControl ? ["continuity:control"] : []),
      ],
    });
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      a.loadAfter - b.loadAfter ||
      b.onTimeRate - a.onTimeRate ||
      a.name.localeCompare(b.name) ||
      a.membershipId.localeCompare(b.membershipId),
  );
  excluded.sort((a, b) => a.name.localeCompare(b.name) || a.membershipId.localeCompare(b.membershipId));
  return { ranked, excluded };
}

// ---------------------------------------------------------------------------------------------
// Reviewer suggestion

export interface ReviewerFacts {
  membershipId: string;
  name: string;
  /** May approve evidence or close tasks in the task's scope. */
  canReview: boolean;
  isDomainOwner: boolean;
  /** Owns the task's control: reviewing its evidence is a segregation-of-duties conflict. */
  ownsControl: boolean;
  /** Open tasks they review now. */
  reviewLoad: number;
  availability: Availability;
}

export interface ReviewerSuggestion {
  membershipId: string;
  name: string;
  isDomainOwner: boolean;
  reviewLoad: number;
}

/**
 * Reviewers for a task: anyone who may approve its evidence, except its owner, the control's
 * owner and people on leave. Domain owners first, then the least busy.
 */
export function suggestReviewers(
  candidates: readonly ReviewerFacts[],
  ownerId: string | null,
  window: { start: string | null; due: string | null; today: string },
  limit = 3,
): ReviewerSuggestion[] {
  return candidates
    .filter(
      (c) =>
        c.canReview &&
        c.membershipId !== ownerId &&
        !c.ownsControl &&
        !onLeave(c.availability, window.start, window.due, window.today),
    )
    .sort(
      (a, b) =>
        Number(b.isDomainOwner) - Number(a.isDomainOwner) ||
        a.reviewLoad - b.reviewLoad ||
        a.name.localeCompare(b.name) ||
        a.membershipId.localeCompare(b.membershipId),
    )
    .slice(0, limit)
    .map(({ membershipId, name, isDomainOwner, reviewLoad }) => ({ membershipId, name, isDomainOwner, reviewLoad }));
}

// ---------------------------------------------------------------------------------------------
// Team health

export interface TeamHealthPolicy {
  /** Load index at which someone counts as overloaded. */
  overloaded: number;
  /** Load index that, held for `burnoutWeeks` weeks in a row, raises a burnout risk. */
  burnout: number;
  burnoutWeeks: number;
  /** Overdue tasks at which someone is flagged. */
  overdueTasks: number;
}

export type HealthFlag = "overloaded" | "burnout_risk" | "overdue" | "idle";

/**
 * Flags for one person. `history` is their weekly load index, newest last, including this week.
 */
export function healthFlags(
  load: number,
  overdue: number,
  history: readonly number[],
  policy: TeamHealthPolicy,
): HealthFlag[] {
  const flags: HealthFlag[] = [];
  if (load >= policy.overloaded) flags.push("overloaded");
  const recent = history.slice(-policy.burnoutWeeks);
  if (recent.length >= policy.burnoutWeeks && recent.every((l) => l >= policy.burnout)) flags.push("burnout_risk");
  if (overdue >= policy.overdueTasks) flags.push("overdue");
  if (load === 0 && overdue === 0) flags.push("idle");
  return flags;
}
