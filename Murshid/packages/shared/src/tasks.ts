import { z } from "zod";
import { LocalizedTextSchema } from "./locale";

/**
 * Task and evidence state machines (docs/ARCHITECTURE.md §11, §13). Pure: the core services
 * check the guards that need data (dependencies, evidence, who is acting) and the database
 * enforces the rest.
 */

export const TASK_STATUSES = ["backlog", "todo", "in_progress", "blocked", "in_review", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "medium", "high", "critical"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** Statuses in which a task still has work to do (counted for workload, reminders, escalations). */
export const OPEN_TASK_STATUSES: readonly TaskStatus[] = ["backlog", "todo", "in_progress", "blocked", "in_review"];

export function isOpenTask(status: TaskStatus): boolean {
  return OPEN_TASK_STATUSES.includes(status);
}

/** What a transition needs besides the right permission. */
export interface TransitionRule {
  /** Every prerequisite task must be done. */
  dependenciesDone?: true;
  /** Every required-evidence item must have approved, unexpired evidence. */
  evidenceApproved?: true;
  /** Must be decided by someone other than the task owner (segregation of duties). */
  notOwner?: true;
  /** The actor must give a reason. */
  reason?: true;
  /** The task must have an owner. */
  owner?: true;
}

export const TASK_TRANSITIONS: Record<TaskStatus, Partial<Record<TaskStatus, TransitionRule>>> = {
  backlog: { todo: {}, cancelled: { reason: true } },
  todo: { in_progress: { dependenciesDone: true, owner: true }, blocked: { reason: true }, backlog: {}, cancelled: { reason: true } },
  in_progress: {
    in_review: { dependenciesDone: true, owner: true },
    blocked: { reason: true },
    todo: {},
    cancelled: { reason: true },
  },
  blocked: { todo: {}, in_progress: { dependenciesDone: true, owner: true }, cancelled: { reason: true } },
  in_review: {
    done: { dependenciesDone: true, evidenceApproved: true, notOwner: true },
    in_progress: { notOwner: true, reason: true },
    cancelled: { reason: true },
  },
  done: { in_progress: { reason: true } },
  cancelled: { backlog: { reason: true } },
};

export function transitionRule(from: TaskStatus, to: TaskStatus): TransitionRule | null {
  return TASK_TRANSITIONS[from][to] ?? null;
}

export function nextStatuses(from: TaskStatus): TaskStatus[] {
  return Object.keys(TASK_TRANSITIONS[from]) as TaskStatus[];
}

/** Who moves a task where: executors work it, reviewers and managers decide it. */
export type TransitionActor = "executor" | "manager";

/**
 * Whether a transition is the executor's own move (start, hand in for review, block) or a
 * manager's decision (close, reopen, cancel, send back). Executors with `task:execute` may make
 * their own moves on their own tasks; everything else needs `task:update` (or, for closing,
 * being the task's reviewer).
 */
export function transitionActor(from: TaskStatus, to: TaskStatus): TransitionActor {
  const executorMoves: Array<[TaskStatus, TaskStatus]> = [
    ["todo", "in_progress"],
    ["in_progress", "in_review"],
    ["in_progress", "blocked"],
    ["todo", "blocked"],
    ["blocked", "in_progress"],
    ["blocked", "todo"],
    ["in_progress", "todo"],
  ];
  return executorMoves.some(([f, t]) => f === from && t === to) ? "executor" : "manager";
}

/** A required-evidence item on a task. criterionIds: the maturity criteria the evidence proves. */
export const RequiredEvidenceSchema = z.object({
  key: z.string().min(1).max(40),
  title: LocalizedTextSchema,
  criterionIds: z.array(z.uuid()).default([]),
  /** The document type the item asks for (setup wizard tasks); evidence for it takes this type. */
  documentType: z.string().max(40).optional(),
});
export type RequiredEvidence = z.infer<typeof RequiredEvidenceSchema>;

export function parseRequiredEvidence(value: unknown): RequiredEvidence[] {
  const parsed = z.array(RequiredEvidenceSchema).safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

/** Required items that no approved, unexpired evidence satisfies yet. */
export function missingEvidence(
  required: readonly RequiredEvidence[],
  links: ReadonlyArray<{ requiredKey: string | null; status: EvidenceStatus; validUntil: Date | null }>,
  asOf: Date,
): RequiredEvidence[] {
  return required.filter(
    (item) =>
      !links.some(
        (l) =>
          l.requiredKey === item.key &&
          l.status === "approved" &&
          (l.validUntil == null || endOfDay(l.validUntil) > asOf),
      ),
  );
}

function endOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1));
}

// ─── Evidence ────────────────────────────────────────────────────────────────

export const EVIDENCE_STATUSES = ["draft", "submitted", "approved", "rejected", "expired"] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export const EVIDENCE_KINDS = ["file", "link", "system_record", "itsm_package"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_TRANSITIONS: Record<EvidenceStatus, readonly EvidenceStatus[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected"],
  approved: ["expired"],
  // A rejected record is final; the submitter uploads a new version.
  rejected: [],
  expired: [],
};

export function canMoveEvidence(from: EvidenceStatus, to: EvidenceStatus): boolean {
  return EVIDENCE_TRANSITIONS[from].includes(to);
}

/** Minimum length of a rejection, override or reopen reason. */
export const REASON_MIN_LENGTH = 10;
