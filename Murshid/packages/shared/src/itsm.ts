import { z } from "zod";
import { LocalizedTextSchema } from "./locale";
import type { Permission } from "./permissions";

/**
 * ITSM state machines and rules (docs/ARCHITECTURE.md §11, §14). Pure and declarative: the core
 * services check the guards that need data (who is acting, linked records) and audit every move.
 */

/** Any of these opens the ITSM area (its pages check their own permission). */
export const ITSM_PERMISSIONS: readonly Permission[] = [
  "itsm.incident:read",
  "itsm.problem:read",
  "itsm.change:read",
  "itsm.request:submit",
  "itsm.request:manage",
  "itsm.cmdb:read",
  "itsm.kb:read",
  "itsm.sla:manage",
  "kpi:read",
];

export const ITSM_RECORD_TYPES = ["incident", "problem", "change", "request", "patch", "release", "ci", "kb_article"] as const;
export type ItsmRecordType = (typeof ITSM_RECORD_TYPES)[number];

/** Reference prefixes, e.g. INC-0042. */
export const ITSM_REF_PREFIX = {
  incident: "INC",
  problem: "PRB",
  known_error: "KE",
  change: "CHG",
  request: "REQ",
  patch: "PAT",
  release: "REL",
  kb_article: "KB",
  cab: "CAB",
} as const;
export type ItsmRefKind = keyof typeof ITSM_REF_PREFIX;

export function itsmRef(kind: ItsmRefKind, number: number): string {
  return `${ITSM_REF_PREFIX[kind]}-${String(number).padStart(4, "0")}`;
}

/** Parses "INC-0042" (any case, padding optional) into its kind and number. */
export function parseItsmRef(ref: string): { kind: ItsmRefKind; number: number } | null {
  const m = /^([a-z]+)-0*(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  const prefix = m[1]!.toUpperCase();
  const kind = (Object.keys(ITSM_REF_PREFIX) as ItsmRefKind[]).find((k) => ITSM_REF_PREFIX[k] === prefix);
  return kind ? { kind, number: Number(m[2]) } : null;
}

/** What a transition needs besides the right permission. */
export interface ItsmTransitionRule {
  reason?: true;
  /** Resolution code and notes (incidents). */
  resolution?: true;
  /** An assignee (incidents, requests). */
  assignee?: true;
  /** A major incident needs its post-incident report first. */
  pirIfMajor?: true;
  /** A workaround (problem → known error). */
  workaround?: true;
  /** A root cause (problem resolved). */
  rootCause?: true;
}

type Machine<S extends string> = Record<S, Partial<Record<S, ItsmTransitionRule>>>;

function next<S extends string>(machine: Machine<S>, from: S): S[] {
  return Object.keys(machine[from]) as S[];
}

function rule<S extends string>(machine: Machine<S>, from: S, to: S): ItsmTransitionRule | null {
  return machine[from][to] ?? null;
}

// ─── Incidents ────────────────────────────────────────────────────────────────

export const INCIDENT_STATUSES = ["new", "assigned", "in_progress", "on_hold", "resolved", "closed", "cancelled"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const OPEN_INCIDENT_STATUSES: readonly IncidentStatus[] = ["new", "assigned", "in_progress", "on_hold"];

export const INCIDENT_TRANSITIONS: Machine<IncidentStatus> = {
  new: { assigned: { assignee: true }, in_progress: { assignee: true }, resolved: { resolution: true }, cancelled: { reason: true } },
  assigned: { in_progress: { assignee: true }, on_hold: { reason: true }, resolved: { resolution: true }, cancelled: { reason: true } },
  in_progress: { on_hold: { reason: true }, resolved: { resolution: true }, assigned: {} },
  on_hold: { in_progress: { assignee: true }, resolved: { resolution: true } },
  resolved: { closed: { pirIfMajor: true }, in_progress: { reason: true, assignee: true } },
  closed: {},
  cancelled: {},
};

export const incidentTransition = (from: IncidentStatus, to: IncidentStatus) => rule(INCIDENT_TRANSITIONS, from, to);
export const nextIncidentStatuses = (from: IncidentStatus) => next(INCIDENT_TRANSITIONS, from);

/** Statuses that count as "responded": the response clock stops on the first of these. */
export const INCIDENT_RESPONDED: readonly IncidentStatus[] = ["in_progress", "on_hold", "resolved", "closed"];

export const INCIDENT_CATEGORIES = ["hardware", "software", "network", "access", "security", "database", "application", "service"] as const;
export const INCIDENT_CHANNELS = ["portal", "phone", "email", "monitoring", "walk_in"] as const;
export const RESOLUTION_CODES = ["fixed", "workaround", "no_fault_found", "user_error", "duplicate", "known_error", "change_rolled_back"] as const;
export type ResolutionCode = (typeof RESOLUTION_CODES)[number];

/** Post-incident report of a major incident. */
export const PirSchema = z.object({
  summary: z.string().trim().min(1).max(4000),
  impact: z.string().trim().min(1).max(4000),
  timeline: z
    .array(z.object({ at: z.string().min(1).max(40), text: z.string().trim().min(1).max(1000) }))
    .min(1)
    .max(50),
  rootCause: z.string().trim().min(1).max(4000),
  actions: z
    .array(z.object({ text: z.string().trim().min(1).max(1000), ownerId: z.uuid().nullable().default(null), due: z.iso.date().nullable().default(null) }))
    .max(30)
    .default([]),
  lessons: z.string().trim().max(4000).default(""),
});
export type Pir = z.infer<typeof PirSchema>;

// ─── Priority ─────────────────────────────────────────────────────────────────

/** Rows are impact 1–3, columns urgency 1–3 (1 = highest); values are priorities 1–4. */
export type PriorityMatrix = number[][];
export const DEFAULT_PRIORITY_MATRIX: PriorityMatrix = [
  [1, 2, 3],
  [2, 3, 4],
  [3, 4, 4],
];
export const PRIORITIES = [1, 2, 3, 4] as const;

export function priorityFor(impact: number, urgency: number, matrix: PriorityMatrix = DEFAULT_PRIORITY_MATRIX): number {
  if (![1, 2, 3].includes(impact) || ![1, 2, 3].includes(urgency)) throw new RangeError("impact and urgency are 1–3");
  return matrix[impact - 1]?.[urgency - 1] ?? DEFAULT_PRIORITY_MATRIX[impact - 1]![urgency - 1]!;
}

export const PriorityMatrixSchema = z
  .array(z.array(z.number().int().min(1).max(4)).length(3))
  .length(3)
  .refine((m) => m[0]![0] === 1, "Highest impact and urgency must be priority 1");

// ─── Problems ─────────────────────────────────────────────────────────────────

export const PROBLEM_STATUSES = ["new", "investigating", "known_error", "resolved", "closed"] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];
export const OPEN_PROBLEM_STATUSES: readonly ProblemStatus[] = ["new", "investigating", "known_error"];

export const PROBLEM_TRANSITIONS: Machine<ProblemStatus> = {
  new: { investigating: { assignee: true }, closed: { reason: true } },
  investigating: { known_error: { workaround: true }, resolved: { rootCause: true }, closed: { reason: true } },
  known_error: { resolved: { rootCause: true }, investigating: {} },
  resolved: { closed: {}, investigating: { reason: true } },
  closed: {},
};
export const problemTransition = (from: ProblemStatus, to: ProblemStatus) => rule(PROBLEM_TRANSITIONS, from, to);
export const nextProblemStatuses = (from: ProblemStatus) => next(PROBLEM_TRANSITIONS, from);

export const FISHBONE_BRANCHES = ["people", "process", "technology", "environment", "suppliers", "measurement"] as const;
export const RcaSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("five_whys"), whys: z.array(z.string().trim().max(1000)).min(1).max(7) }),
  z.object({
    method: z.literal("fishbone"),
    branches: z.partialRecord(z.enum(FISHBONE_BRANCHES), z.array(z.string().trim().min(1).max(500)).max(10)),
  }),
]);
export type Rca = z.infer<typeof RcaSchema>;

// ─── Changes ──────────────────────────────────────────────────────────────────

export const CHANGE_TYPES = ["standard", "normal", "emergency"] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
export const CHANGE_STATUSES = [
  "draft",
  "submitted",
  "assessment",
  "cab_review",
  "approved",
  "scheduled",
  "implementing",
  "review",
  "closed",
  "rejected",
  "failed",
  "rolled_back",
  "cancelled",
] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];
export const OPEN_CHANGE_STATUSES: readonly ChangeStatus[] = [
  "draft",
  "submitted",
  "assessment",
  "cab_review",
  "approved",
  "scheduled",
  "implementing",
  "review",
  "failed",
  "rolled_back",
];
/** Statuses in which a change holds its window (for conflict detection). */
export const SCHEDULED_CHANGE_STATUSES: readonly ChangeStatus[] = ["approved", "scheduled", "implementing"];
export const CHANGE_OUTCOMES = ["successful", "successful_with_issues", "failed", "rolled_back"] as const;
export type ChangeOutcome = (typeof CHANGE_OUTCOMES)[number];

export interface ChangeTransitionRule {
  reason?: true;
  /** Implementation, test and rollback plans and a window (standard changes take them from the template). */
  plans?: true;
  /** A planned window. */
  window?: true;
  /** Security review approved when required. */
  securityReview?: true;
  /** A CAB (or ECAB) decision to approve. */
  cabApproval?: true;
  /** An outcome. */
  outcome?: true;
  /** A post-implementation review. */
  pir?: true;
  /** Only the change manager (itsm.change:manage) may make this move, never the requester alone. */
  manager?: true;
}

const CHANGE_FLOW: Record<ChangeType, Partial<Record<ChangeStatus, Partial<Record<ChangeStatus, ChangeTransitionRule>>>>> = {
  // Pre-approved from a template: straight to the schedule.
  standard: {
    draft: { scheduled: { plans: true, window: true }, cancelled: { reason: true } },
    scheduled: { implementing: {}, cancelled: { reason: true } },
    implementing: { review: { outcome: true }, failed: { reason: true }, rolled_back: { reason: true } },
    failed: { review: { outcome: true } },
    rolled_back: { review: { outcome: true } },
    review: { closed: { pir: true } },
  },
  normal: {
    draft: { submitted: { plans: true, window: true }, cancelled: { reason: true } },
    submitted: { assessment: { manager: true }, draft: { reason: true }, cancelled: { reason: true } },
    assessment: { cab_review: { manager: true, securityReview: true }, rejected: { manager: true, reason: true }, draft: { manager: true, reason: true } },
    cab_review: { approved: { cabApproval: true }, rejected: { reason: true }, assessment: { manager: true, reason: true } },
    approved: { scheduled: { manager: true, window: true }, cancelled: { reason: true } },
    scheduled: { implementing: {}, cancelled: { reason: true } },
    implementing: { review: { outcome: true }, failed: { reason: true }, rolled_back: { reason: true } },
    failed: { review: { outcome: true } },
    rolled_back: { review: { outcome: true } },
    review: { closed: { manager: true, pir: true } },
  },
  // Emergency CAB first, then straight to implementation; reviewed afterwards.
  emergency: {
    draft: { submitted: { plans: true }, cancelled: { reason: true } },
    submitted: { cab_review: { manager: true }, cancelled: { reason: true } },
    cab_review: { approved: { cabApproval: true }, rejected: { reason: true } },
    approved: { implementing: {}, cancelled: { reason: true } },
    implementing: { review: { outcome: true }, failed: { reason: true }, rolled_back: { reason: true } },
    failed: { review: { outcome: true } },
    rolled_back: { review: { outcome: true } },
    review: { closed: { manager: true, pir: true } },
  },
};

export function changeTransition(type: ChangeType, from: ChangeStatus, to: ChangeStatus): ChangeTransitionRule | null {
  return CHANGE_FLOW[type][from]?.[to] ?? null;
}

export function nextChangeStatuses(type: ChangeType, from: ChangeStatus): ChangeStatus[] {
  return Object.keys(CHANGE_FLOW[type][from] ?? {}) as ChangeStatus[];
}

/** The outcome a move records when it implies one. */
export function impliedOutcome(to: ChangeStatus): ChangeOutcome | null {
  return to === "failed" ? "failed" : to === "rolled_back" ? "rolled_back" : null;
}

export const RISK_LEVELS = ["low", "medium", "high", "critical"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

/**
 * The change risk questionnaire. Answers carry points; the total gives the level. Labels live in
 * the UI messages (keyed by question and answer); the scoring lives here so it is testable.
 */
export const RISK_QUESTIONS = [
  { key: "scope", answers: { single_ci: 0, several_cis: 2, critical_service: 4 } },
  { key: "outage", answers: { none: 0, within_window: 1, customer_facing: 3 } },
  { key: "complexity", answers: { routine: 0, moderate: 2, complex: 3 } },
  { key: "testing", answers: { tested_like_production: 0, partly_tested: 2, untested: 4 } },
  { key: "rollback", answers: { tested: 0, documented_untested: 2, none: 4 } },
  { key: "experience", answers: { done_before: 0, first_time: 2 } },
  { key: "security", answers: { none: 0, configuration: 2, security_controls: 4 } },
] as const satisfies ReadonlyArray<{ key: string; answers: Record<string, number> }>;
export type RiskQuestionKey = (typeof RISK_QUESTIONS)[number]["key"];
export type RiskAnswers = Partial<Record<RiskQuestionKey, string>>;

export const RISK_MAX_SCORE = RISK_QUESTIONS.reduce((s, q) => s + Math.max(...Object.values(q.answers)), 0);

export interface RiskResult {
  score: number;
  level: RiskLevel;
  /** Questions not answered yet. */
  missing: RiskQuestionKey[];
}

export function scoreRisk(answers: RiskAnswers): RiskResult {
  let score = 0;
  const missing: RiskQuestionKey[] = [];
  for (const q of RISK_QUESTIONS) {
    const a = answers[q.key];
    const points = a === undefined ? undefined : (q.answers as Record<string, number>)[a];
    if (points === undefined) missing.push(q.key);
    else score += points;
  }
  return { score, level: riskLevelFor(score), missing };
}

export function riskLevelFor(score: number): RiskLevel {
  if (score <= 4) return "low";
  if (score <= 9) return "medium";
  if (score <= 15) return "high";
  return "critical";
}

/**
 * CAB approvals that approve a change: one emergency-CAB approval for an emergency change; two
 * CAB approvals for a normal change (three when the risk is critical). Any rejection rejects.
 */
export function cabApprovalsNeeded(type: ChangeType, level: RiskLevel): number {
  if (type === "emergency") return 1;
  if (type === "standard") return 0;
  return level === "critical" ? 3 : 2;
}

export type CabOutcome = "approved" | "rejected" | "pending";

/** The outcome of the votes cast so far (abstentions count for nothing). */
export function cabOutcome(type: ChangeType, level: RiskLevel, votes: ReadonlyArray<{ approverId: string; decision: "approve" | "reject" | "abstain" }>): CabOutcome {
  if (votes.some((v) => v.decision === "reject")) return "rejected";
  const approvers = new Set(votes.filter((v) => v.decision === "approve").map((v) => v.approverId));
  return approvers.size >= cabApprovalsNeeded(type, level) ? "approved" : "pending";
}

/** A security review is required for medium risk or higher, or when a security-relevant CI is affected. */
export function needsSecurityReview(level: RiskLevel, securityRelevantCi: boolean): boolean {
  return securityRelevantCi || level !== "low";
}

export interface TimeWindow {
  start: Date;
  end: Date;
}

export function overlaps(a: TimeWindow, b: TimeWindow): boolean {
  return a.start < b.end && b.start < a.end;
}

export interface FreezeRule extends TimeWindow {
  ciClasses: readonly string[];
  serviceIds: readonly string[];
  allowEmergency: boolean;
}

/** Whether a freeze window blocks a change on these CIs (by class and business service). */
export function freezeApplies(
  freeze: FreezeRule,
  change: TimeWindow & { type: ChangeType; ciClasses: readonly string[]; serviceIds: readonly string[] },
): boolean {
  if (!overlaps(freeze, change)) return false;
  if (change.type === "emergency" && freeze.allowEmergency) return false;
  const classHit = freeze.ciClasses.length === 0 || change.ciClasses.some((c) => freeze.ciClasses.includes(c));
  const serviceHit = freeze.serviceIds.length === 0 || change.serviceIds.some((s) => freeze.serviceIds.includes(s));
  return classHit && serviceHit;
}

/** Post-implementation review of a change. */
export const ChangePirSchema = z.object({
  objectivesMet: z.boolean(),
  incidentsCaused: z.number().int().min(0).max(1000).default(0),
  notes: z.string().trim().min(1).max(4000),
});
export type ChangePir = z.infer<typeof ChangePirSchema>;

// ─── Service requests ─────────────────────────────────────────────────────────

export const REQUEST_STATUSES = ["submitted", "pending_approval", "approved", "in_fulfilment", "fulfilled", "rejected", "cancelled", "closed"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const OPEN_REQUEST_STATUSES: readonly RequestStatus[] = ["submitted", "pending_approval", "approved", "in_fulfilment"];

/** Moves people make; approval outcomes are applied by the approvals module. */
export const REQUEST_TRANSITIONS: Machine<RequestStatus> = {
  submitted: { in_fulfilment: { assignee: true }, cancelled: { reason: true } },
  pending_approval: { cancelled: { reason: true } },
  approved: { in_fulfilment: { assignee: true }, cancelled: { reason: true } },
  in_fulfilment: { fulfilled: {}, cancelled: { reason: true } },
  fulfilled: { closed: {}, in_fulfilment: { reason: true } },
  rejected: {},
  cancelled: {},
  closed: {},
};
export const requestTransition = (from: RequestStatus, to: RequestStatus) => rule(REQUEST_TRANSITIONS, from, to);
export const nextRequestStatuses = (from: RequestStatus) => next(REQUEST_TRANSITIONS, from);

export const CATALOG_FIELD_TYPES = ["text", "textarea", "number", "date", "select", "checkbox"] as const;

export const CatalogFieldSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  type: z.enum(CATALOG_FIELD_TYPES),
  label: LocalizedTextSchema,
  help: LocalizedTextSchema.optional(),
  required: z.boolean().default(false),
  options: z.array(z.object({ value: z.string().min(1).max(60), label: LocalizedTextSchema })).max(50).optional(),
  maxLength: z.number().int().min(1).max(4000).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});
export type CatalogField = z.infer<typeof CatalogFieldSchema>;

export const CatalogFormSchema = z
  .array(CatalogFieldSchema)
  .max(30)
  .refine((fields) => new Set(fields.map((f) => f.key)).size === fields.length, "Field keys must be unique")
  .refine((fields) => fields.every((f) => f.type !== "select" || (f.options?.length ?? 0) > 0), "Select fields need options");

export type CatalogAnswers = Record<string, string | number | boolean>;
export type FieldError = "required" | "too_long" | "not_a_number" | "too_small" | "too_large" | "not_a_date" | "not_an_option" | "unknown_field";

/** Checks answers against a catalog form; returns the cleaned answers or per-field errors. */
export function validateAnswers(
  form: readonly CatalogField[],
  raw: Record<string, unknown>,
): { ok: true; answers: CatalogAnswers } | { ok: false; errors: Record<string, FieldError> } {
  const errors: Record<string, FieldError> = {};
  const answers: CatalogAnswers = {};
  const known = new Set(form.map((f) => f.key));
  for (const key of Object.keys(raw)) if (!known.has(key)) errors[key] = "unknown_field";
  for (const f of form) {
    const v = raw[f.key];
    const empty = v === undefined || v === null || (typeof v === "string" && v.trim() === "") || (f.type === "checkbox" && v === false);
    if (empty) {
      if (f.required) errors[f.key] = "required";
      else if (f.type === "checkbox") answers[f.key] = false;
      continue;
    }
    switch (f.type) {
      case "text":
      case "textarea": {
        const s = String(v).trim();
        if (s.length > (f.maxLength ?? (f.type === "text" ? 200 : 4000))) errors[f.key] = "too_long";
        else answers[f.key] = s;
        break;
      }
      case "number": {
        const n = typeof v === "number" ? v : Number(String(v).trim());
        if (!Number.isFinite(n)) errors[f.key] = "not_a_number";
        else if (f.min !== undefined && n < f.min) errors[f.key] = "too_small";
        else if (f.max !== undefined && n > f.max) errors[f.key] = "too_large";
        else answers[f.key] = n;
        break;
      }
      case "date": {
        const s = String(v).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) errors[f.key] = "not_a_date";
        else answers[f.key] = s;
        break;
      }
      case "select": {
        const s = String(v);
        if (!f.options?.some((o) => o.value === s)) errors[f.key] = "not_an_option";
        else answers[f.key] = s;
        break;
      }
      case "checkbox":
        answers[f.key] = v === true || v === "true" || v === "on";
        break;
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}

// ─── Patches ──────────────────────────────────────────────────────────────────

export const PATCH_SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type PatchSeverity = (typeof PATCH_SEVERITIES)[number];
export const PATCH_STATUSES = ["open", "in_progress", "completed", "exception", "cancelled"] as const;
export type PatchStatus = (typeof PATCH_STATUSES)[number];
export const DEPLOYMENT_STATUSES = ["pending", "deployed", "failed", "not_applicable", "excepted"] as const;
export type DeploymentStatus = (typeof DEPLOYMENT_STATUSES)[number];

/** Default days from a vendor's release to the patch target; the tenant's policy can change them. */
export const DEFAULT_PATCH_TARGET_DAYS: Record<PatchSeverity, number> = { critical: 14, high: 30, medium: 60, low: 90 };

/** Share of in-scope CIs patched (not-applicable CIs are out of scope). */
export function patchCoverage(statuses: readonly DeploymentStatus[]): { deployed: number; inScope: number; share: number | null } {
  const inScope = statuses.filter((s) => s !== "not_applicable").length;
  const deployed = statuses.filter((s) => s === "deployed").length;
  return { deployed, inScope, share: inScope ? deployed / inScope : null };
}

// ─── CMDB ─────────────────────────────────────────────────────────────────────

export const CI_CLASSES = [
  "business_service",
  "application",
  "server",
  "database",
  "network_device",
  "storage",
  "security_device",
  "cloud_service",
  "end_user_device",
] as const;
export type CiClass = (typeof CI_CLASSES)[number];
export const CI_STATUSES = ["planned", "active", "maintenance", "retired"] as const;
export const CI_ENVIRONMENTS = ["production", "dr", "test", "development"] as const;
export const CRITICALITIES = ["critical", "high", "medium", "low"] as const;
export const CI_RELATION_TYPES = ["depends_on", "runs_on", "connects_to", "part_of"] as const;
export type CiRelationType = (typeof CI_RELATION_TYPES)[number];

/** CI fields a reconciliation compares with discovery data. */
export const RECONCILED_FIELDS = ["ciClass", "environment", "status", "ip", "os", "version"] as const;
