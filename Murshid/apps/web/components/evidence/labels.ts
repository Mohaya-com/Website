export const EVIDENCE_QUEUES = ["review", "mine", "expiring", "all"] as const;
export type EvidenceQueue = (typeof EVIDENCE_QUEUES)[number];

export const COACH_VERDICT_VARIANT = {
  likely_sufficient: "success",
  needs_work: "warning",
  insufficient: "destructive",
} as const;

export const CHECK_SEVERITY_VARIANT = {
  ok: "success",
  info: "muted",
  warning: "warning",
  problem: "destructive",
} as const;

export const CRITERION_VARIANT = {
  covered: "success",
  partial: "warning",
  missing: "destructive",
} as const;
