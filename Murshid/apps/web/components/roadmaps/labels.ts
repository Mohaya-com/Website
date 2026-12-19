export const ROADMAP_STATUS_VARIANT = {
  draft: "muted",
  proposed: "warning",
  approved: "success",
  active: "success",
  superseded: "outline",
} as const;

export const APPROVAL_STATUS_VARIANT = {
  pending: "warning",
  approved: "success",
  rejected: "destructive",
  cancelled: "muted",
} as const;
