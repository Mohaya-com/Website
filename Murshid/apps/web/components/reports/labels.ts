type Variant = "default" | "success" | "warning" | "destructive" | "muted" | "outline";

export const PLAN_STATUS_VARIANT: Record<string, Variant> = { ahead: "success", on_track: "default", behind: "warning", unknown: "muted" };
export const DOCUMENT_STATUS_VARIANT: Record<string, Variant> = { draft: "muted", in_review: "warning", approved: "success", published: "success", retired: "outline" };
export const INSPECTION_STATUS_VARIANT: Record<string, Variant> = { in_progress: "default", scored: "success", cancelled: "outline" };
export const GAP_STATUS_VARIANT: Record<string, Variant> = { open: "muted", proposed: "warning", accepted: "success", rejected: "outline" };
export const RATING_VARIANT: Record<string, Variant> = { ready: "success", partially_ready: "warning", not_ready: "destructive" };
export const SEVERITY_VARIANT: Record<string, Variant> = { high: "destructive", medium: "warning", low: "muted" };
export const REGULATORY_STATUS_VARIANT: Record<string, Variant> = { registered: "muted", analysed: "default", in_review: "warning", approved: "success", rejected: "destructive" };
export const IMPACT_DECISION_VARIANT: Record<string, Variant> = { proposed: "muted", accepted: "success", rejected: "outline" };
