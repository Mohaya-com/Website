export type TimerState = "normal" | "approaching" | "overdue";

export interface VisitThresholds {
  /** minutes at which the visit turns amber */
  warningMinutes: number;
  /** minutes at which the visit turns red (escalation) */
  escalationMinutes: number;
}

export const DEFAULT_THRESHOLDS: Record<"delivery" | "visitor" | "maintenance", VisitThresholds> = {
  delivery: { warningMinutes: 15, escalationMinutes: 25 },
  visitor: { warningMinutes: 240, escalationMinutes: 480 },
  maintenance: { warningMinutes: 180, escalationMinutes: 360 },
};

/** An overdue visit is a prompt for human review — not evidence of wrongdoing. */
export function timerState(minutes: number, t: VisitThresholds): TimerState {
  if (minutes >= t.escalationMinutes) return "overdue";
  if (minutes >= t.warningMinutes) return "approaching";
  return "normal";
}
