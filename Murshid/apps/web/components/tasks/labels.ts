import type { EvidenceStatus, TaskPriority, TaskStatus } from "@murshid/shared";

export const TASK_STATUS_VARIANT: Record<TaskStatus, "muted" | "default" | "accent" | "warning" | "success" | "destructive" | "outline"> = {
  backlog: "muted",
  todo: "default",
  in_progress: "accent",
  blocked: "destructive",
  in_review: "warning",
  done: "success",
  cancelled: "outline",
};

export const PRIORITY_VARIANT: Record<TaskPriority, "muted" | "default" | "warning" | "destructive"> = {
  low: "muted",
  medium: "default",
  high: "warning",
  critical: "destructive",
};

export const EVIDENCE_STATUS_VARIANT: Record<EvidenceStatus, "muted" | "warning" | "success" | "destructive" | "outline"> = {
  draft: "muted",
  submitted: "warning",
  approved: "success",
  rejected: "destructive",
  expired: "outline",
};

/** Bar fill per status in the timeline (SVG needs colors, not classes). */
export const STATUS_FILL: Record<TaskStatus, string> = {
  backlog: "#becae0",
  todo: "#7d8bab",
  in_progress: "#1b418d",
  blocked: "#a32a16",
  in_review: "#db9a2f",
  done: "#1f6b3b",
  cancelled: "#eedbc5",
};

export const TASK_VIEWS = ["board", "list", "gantt", "calendar"] as const;
export type TaskView = (typeof TASK_VIEWS)[number];
export const TASK_SCOPES = ["all", "mine", "reviewing"] as const;
export type TaskScope = (typeof TASK_SCOPES)[number];

/** Board columns, in order; cancelled tasks are left off the board. */
export const BOARD_COLUMNS: TaskStatus[] = ["backlog", "todo", "in_progress", "blocked", "in_review", "done"];

/**
 * The assignment engine's score components and the exclusions a manager may override, for client
 * components. They mirror `ASSIGNMENT_COMPONENTS` and `OVERRIDABLE_EXCLUSIONS` in
 * `@murshid/core/assignment`, which client code must not import (it would bundle the database).
 */
export const SCORE_COMPONENTS = ["skill", "certification", "fit", "workload", "onTime", "continuity"] as const;
export const OVERRIDABLE = ["on_leave", "over_capacity"] as const;
