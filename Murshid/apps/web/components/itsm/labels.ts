type Variant = "muted" | "default" | "accent" | "warning" | "success" | "destructive" | "outline";

export const INCIDENT_STATUS_VARIANT: Record<string, Variant> = {
  new: "default",
  assigned: "default",
  in_progress: "accent",
  on_hold: "warning",
  resolved: "success",
  closed: "muted",
  cancelled: "outline",
};

export const PROBLEM_STATUS_VARIANT: Record<string, Variant> = {
  new: "default",
  investigating: "accent",
  known_error: "warning",
  resolved: "success",
  closed: "muted",
};

export const CHANGE_STATUS_VARIANT: Record<string, Variant> = {
  draft: "muted",
  submitted: "default",
  assessment: "default",
  cab_review: "warning",
  approved: "accent",
  scheduled: "accent",
  implementing: "accent",
  review: "warning",
  closed: "success",
  rejected: "destructive",
  failed: "destructive",
  rolled_back: "destructive",
  cancelled: "outline",
};

export const REQUEST_STATUS_VARIANT: Record<string, Variant> = {
  submitted: "default",
  pending_approval: "warning",
  approved: "accent",
  in_fulfilment: "accent",
  fulfilled: "success",
  rejected: "destructive",
  cancelled: "outline",
  closed: "muted",
};

export const PATCH_STATUS_VARIANT: Record<string, Variant> = {
  open: "default",
  in_progress: "accent",
  completed: "success",
  exception: "warning",
  cancelled: "outline",
};

export const RELEASE_STATUS_VARIANT: Record<string, Variant> = {
  planned: "default",
  in_progress: "accent",
  deployed: "success",
  cancelled: "outline",
};

export const RISK_VARIANT: Record<string, Variant> = { low: "muted", medium: "default", high: "warning", critical: "destructive" };
export const SEVERITY_VARIANT = RISK_VARIANT;
export const CRITICALITY_VARIANT = RISK_VARIANT;

export const PRIORITY_VARIANT: Record<number, Variant> = { 1: "destructive", 2: "warning", 3: "default", 4: "muted" };

export const KPI_STATUS_VARIANT: Record<string, Variant> = {
  met: "success",
  warning: "warning",
  missed: "destructive",
  no_target: "outline",
  no_data: "muted",
};

export const ARTICLE_STATUS_VARIANT: Record<string, Variant> = { draft: "muted", published: "success", retired: "outline" };

export const PACKAGE_STATUS_VARIANT: Record<string, Variant> = {
  generated: "muted",
  submitted: "warning",
  approved: "success",
  rejected: "destructive",
};

/** True for a v4 UUID-looking route parameter. */
export const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);

/** Product names of the systems incidents are imported from; other sources show as stored. */
const SOURCE_NAMES: Record<string, string> = { servicenow: "ServiceNow", jira_sm: "Jira Service Management" };

export function sourceName(source: string | null): string | null {
  return source ? (SOURCE_NAMES[source] ?? source) : null;
}
