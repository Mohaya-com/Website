import type { ChangeOutcome, ChangeStatus, ChangeType, LocalizedText, PatchSeverity } from "@murshid/shared";
import { lt, zonedInstant } from "@murshid/shared";

/**
 * Automatic KPI calculators (PLAN 4.9, docs/ARCHITECTURE.md §14). Pure functions over plain
 * records for one period [start, end): the service loads the records, these do the counting.
 * Every result carries its numerator and denominator so a reviewer can check the arithmetic.
 */

export interface Period {
  start: Date;
  /** Exclusive. */
  end: Date;
}

export interface KpiIncident {
  priority: number;
  openedAt: Date;
  respondedAt: Date | null;
  resolvedAt: Date | null;
  major: boolean;
  pirCompletedAt: Date | null;
  problemId: string | null;
  status: string;
}

export interface KpiTimer {
  recordType: string;
  kind: "response" | "resolution";
  stoppedAt: Date | null;
  breached: boolean;
  serviceId: string | null;
  serviceName?: string | null;
  cancelled?: boolean;
}

export interface KpiProblem {
  openedAt: Date;
  status: string;
  resolvedAt: Date | null;
  closedAt: Date | null;
}

export interface KpiKnownError {
  publishedAt: Date | null;
}

export interface KpiChange {
  type: ChangeType;
  status: ChangeStatus;
  submittedAt: Date | null;
  actualStart: Date | null;
  closedAt: Date | null;
  outcome: ChangeOutcome | null;
  hasRollbackPlan: boolean;
  pirCompletedAt: Date | null;
  /** An approving CAB, ECAB or change-manager decision is on record. */
  cabApproved: boolean;
}

export interface KpiPatch {
  severity: PatchSeverity;
  releasedAt: Date;
  targetDate: Date;
  completedAt: Date | null;
  status: string;
}

export interface KpiCi {
  ciClass: string;
  criticality: string;
  status: string;
  ownerId: string | null;
  lastReconciledAt: Date | null;
  /** Number of dependency relationships (outgoing depends_on / runs_on). */
  dependencies: number;
}

export interface KpiInputs {
  period: Period;
  incidents?: KpiIncident[];
  timers?: KpiTimer[];
  problems?: KpiProblem[];
  knownErrors?: KpiKnownError[];
  changes?: KpiChange[];
  patches?: KpiPatch[];
  cis?: KpiCi[];
  /** A CI counts as reconciled within this many days of the period end. */
  reconcileFreshDays?: number;
}

export interface KpiResult {
  /** null when there was nothing to measure. */
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  details?: Record<string, unknown>;
}

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const within = (d: Date | null | undefined, p: Period): d is Date => !!d && d >= p.start && d < p.end;
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

function share(numerator: number, denominator: number, details?: Record<string, unknown>): KpiResult {
  return denominator
    ? { value: round((numerator / denominator) * 100), numerator, denominator, ...(details ? { details } : {}) }
    : { value: null, numerator: 0, denominator: 0, ...(details ? { details } : {}) };
}

function mean(values: number[], digits = 1): KpiResult {
  if (!values.length) return { value: null, numerator: 0, denominator: 0 };
  const sum = values.reduce((s, v) => s + v, 0);
  return { value: round(sum / values.length, digits), numerator: round(sum, digits), denominator: values.length };
}

function byKey<T>(items: T[], key: (t: T) => string, value: (group: T[]) => number | null): Record<string, number | null> {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return Object.fromEntries([...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, g]) => [k, value(g)]));
}

export const CALCULATORS = {
  /** Mean minutes from logging to first response, incidents opened in the period. */
  inc_mtta(i: KpiInputs): KpiResult {
    const rows = (i.incidents ?? []).filter((x) => within(x.openedAt, i.period) && x.respondedAt);
    const minutes = (x: KpiIncident) => (x.respondedAt!.getTime() - x.openedAt.getTime()) / MINUTE;
    return {
      ...mean(rows.map(minutes)),
      details: { byPriority: byKey(rows, (x) => `P${x.priority}`, (g) => mean(g.map(minutes)).value) },
    };
  },
  /** Mean hours from logging to resolution, incidents resolved in the period. */
  inc_mttr(i: KpiInputs): KpiResult {
    const rows = (i.incidents ?? []).filter((x) => within(x.resolvedAt, i.period));
    const hours = (x: KpiIncident) => (x.resolvedAt!.getTime() - x.openedAt.getTime()) / HOUR;
    return {
      ...mean(rows.map(hours)),
      details: { byPriority: byKey(rows, (x) => `P${x.priority}`, (g) => mean(g.map(hours)).value) },
    };
  },
  /** % of incident resolution clocks stopped in the period within target. */
  inc_sla_met(i: KpiInputs): KpiResult {
    const rows = (i.timers ?? []).filter((t) => t.recordType === "incident" && t.kind === "resolution" && !t.cancelled && within(t.stoppedAt, i.period));
    return share(rows.filter((t) => !t.breached).length, rows.length);
  },
  /** % of major incidents resolved in the period that have a post-incident report. */
  inc_major_pir(i: KpiInputs): KpiResult {
    const rows = (i.incidents ?? []).filter((x) => x.major && within(x.resolvedAt, i.period));
    return share(rows.filter((x) => x.pirCompletedAt).length, rows.length);
  },
  /** % of P1/P2 incidents opened in the period that are linked to a problem. */
  prb_p12_linked(i: KpiInputs): KpiResult {
    const rows = (i.incidents ?? []).filter((x) => x.priority <= 2 && within(x.openedAt, i.period) && x.status !== "cancelled");
    return share(rows.filter((x) => x.problemId).length, rows.length);
  },
  /** Average age in days of problems still open at the end of the period. */
  prb_open_age(i: KpiInputs): KpiResult {
    const end = i.period.end;
    const open = (i.problems ?? []).filter(
      (p) => p.openedAt < end && !(p.resolvedAt && p.resolvedAt < end) && !(p.closedAt && p.closedAt < end),
    );
    return mean(open.map((p) => (end.getTime() - p.openedAt.getTime()) / DAY));
  },
  /** Known errors published in the period. */
  prb_known_errors(i: KpiInputs): KpiResult {
    const n = (i.knownErrors ?? []).filter((k) => within(k.publishedAt, i.period)).length;
    return { value: n, numerator: n, denominator: null };
  },
  /** % of normal and emergency changes implemented in the period with an approving CAB record. */
  chg_cab_approved(i: KpiInputs): KpiResult {
    const rows = (i.changes ?? []).filter((c) => c.type !== "standard" && within(c.actualStart, i.period));
    return share(rows.filter((c) => c.cabApproved).length, rows.length, {
      byType: byKey(rows, (c) => c.type, (g) => share(g.filter((c) => c.cabApproved).length, g.length).value),
    });
  },
  /** % of changes submitted in the period that were emergency changes. */
  chg_emergency_share(i: KpiInputs): KpiResult {
    const rows = (i.changes ?? []).filter((c) => within(c.submittedAt, i.period));
    return share(rows.filter((c) => c.type === "emergency").length, rows.length);
  },
  /** % of changes closed in the period whose outcome was successful (with or without issues). */
  chg_success_rate(i: KpiInputs): KpiResult {
    const rows = (i.changes ?? []).filter((c) => within(c.closedAt, i.period) && c.outcome);
    const ok = (c: KpiChange) => c.outcome === "successful" || c.outcome === "successful_with_issues";
    return share(rows.filter(ok).length, rows.length, {
      byOutcome: byKey(rows, (c) => c.outcome!, (g) => g.length),
    });
  },
  /** % of normal and emergency changes submitted in the period with a rollback plan. */
  chg_rollback_plan(i: KpiInputs): KpiResult {
    const rows = (i.changes ?? []).filter((c) => c.type !== "standard" && within(c.submittedAt, i.period));
    return share(rows.filter((c) => c.hasRollbackPlan).length, rows.length);
  },
  /** % of changes implemented in the period that have a post-implementation review. */
  chg_pir_done(i: KpiInputs): KpiResult {
    const rows = (i.changes ?? []).filter((c) => within(c.actualStart, i.period) && !["implementing"].includes(c.status));
    return share(rows.filter((c) => c.pirCompletedAt).length, rows.length);
  },
  /** % of patches due in the period completed by their target date (exceptions excluded). */
  pat_within_target(i: KpiInputs): KpiResult {
    const rows = (i.patches ?? []).filter((p) => within(p.targetDate, i.period) && p.status !== "exception" && p.status !== "cancelled");
    const ok = (p: KpiPatch) => !!p.completedAt && p.completedAt.getTime() < p.targetDate.getTime() + DAY;
    return share(rows.filter(ok).length, rows.length, {
      bySeverity: byKey(rows, (p) => p.severity, (g) => share(g.filter(ok).length, g.length).value),
    });
  },
  /** Mean days from vendor release to completion, patches completed in the period. */
  pat_mttp(i: KpiInputs): KpiResult {
    const rows = (i.patches ?? []).filter((p) => within(p.completedAt, i.period));
    const days = (p: KpiPatch) => (p.completedAt!.getTime() - p.releasedAt.getTime()) / DAY;
    return { ...mean(rows.map(days)), details: { bySeverity: byKey(rows, (p) => p.severity, (g) => mean(g.map(days)).value) } };
  },
  /** % of active CIs with an owner. */
  cmdb_owner(i: KpiInputs): KpiResult {
    const rows = (i.cis ?? []).filter((c) => c.status !== "retired");
    return share(rows.filter((c) => c.ownerId).length, rows.length);
  },
  /** % of active CIs reconciled against discovery data within N days of the period end. */
  cmdb_reconciled(i: KpiInputs): KpiResult {
    const fresh = (i.reconcileFreshDays ?? 30) * DAY;
    const rows = (i.cis ?? []).filter((c) => c.status !== "retired" && c.ciClass !== "business_service");
    const ok = (c: KpiCi) => !!c.lastReconciledAt && c.lastReconciledAt < i.period.end && i.period.end.getTime() - c.lastReconciledAt.getTime() <= fresh;
    return share(rows.filter(ok).length, rows.length);
  },
  /** % of critical business services with their dependencies mapped. */
  cmdb_services_mapped(i: KpiInputs): KpiResult {
    const rows = (i.cis ?? []).filter((c) => c.ciClass === "business_service" && c.criticality === "critical" && c.status !== "retired");
    return share(rows.filter((c) => c.dependencies > 0).length, rows.length);
  },
  /** % of SLA resolution clocks (incidents and requests) stopped in the period within target, per service. */
  sla_met(i: KpiInputs): KpiResult {
    const rows = (i.timers ?? []).filter((t) => t.kind === "resolution" && !t.cancelled && within(t.stoppedAt, i.period));
    return share(rows.filter((t) => !t.breached).length, rows.length, {
      byService: byKey(
        rows,
        (t) => t.serviceName ?? t.serviceId ?? "-",
        (g) => share(g.filter((t) => !t.breached).length, g.length).value,
      ),
    });
  },
} satisfies Record<string, (i: KpiInputs) => KpiResult>;

export type CalculatorKey = keyof typeof CALCULATORS;

export function isCalculator(key: string | null | undefined): key is CalculatorKey {
  return !!key && key in CALCULATORS;
}

export type KpiUnit = "percent" | "minutes" | "hours" | "days" | "count";
export type KpiDirection = "higher" | "lower";

export interface KpiCatalogueEntry {
  code: CalculatorKey;
  name: LocalizedText;
  unit: KpiUnit;
  direction: KpiDirection;
  target: number | null;
  warning: number | null;
  /** The ITSM record type it is computed from (decides which records the package lists). */
  source: "incident" | "problem" | "change" | "patch" | "ci" | "sla";
}

/** The default automatic KPIs. Targets are starting points the tenant should set. */
export const KPI_CATALOGUE: KpiCatalogueEntry[] = [
  { code: "inc_mtta", name: lt("متوسط زمن الاستجابة للحوادث", "Mean time to acknowledge incidents"), unit: "minutes", direction: "lower", target: 30, warning: 60, source: "incident" },
  { code: "inc_mttr", name: lt("متوسط زمن حل الحوادث", "Mean time to resolve incidents"), unit: "hours", direction: "lower", target: 8, warning: 16, source: "incident" },
  { code: "inc_sla_met", name: lt("الحوادث المحلولة ضمن المهلة", "Incidents resolved within SLA"), unit: "percent", direction: "higher", target: 95, warning: 90, source: "incident" },
  { code: "inc_major_pir", name: lt("الحوادث الكبرى ذات تقرير ما بعد الحادثة", "Major incidents with a post-incident report"), unit: "percent", direction: "higher", target: 100, warning: 90, source: "incident" },
  { code: "prb_p12_linked", name: lt("حوادث P1/P2 المرتبطة بمشكلة", "P1/P2 incidents linked to a problem"), unit: "percent", direction: "higher", target: 80, warning: 60, source: "problem" },
  { code: "prb_open_age", name: lt("متوسط عمر المشكلات المفتوحة", "Average age of open problems"), unit: "days", direction: "lower", target: 60, warning: 90, source: "problem" },
  { code: "prb_known_errors", name: lt("الأخطاء المعروفة المنشورة", "Known errors published"), unit: "count", direction: "higher", target: null, warning: null, source: "problem" },
  { code: "chg_cab_approved", name: lt("التغييرات ذات اعتماد موثق من مجلس التغيير", "Changes with an approved CAB record"), unit: "percent", direction: "higher", target: 100, warning: 95, source: "change" },
  { code: "chg_emergency_share", name: lt("نسبة التغييرات الطارئة", "Share of emergency changes"), unit: "percent", direction: "lower", target: 10, warning: 15, source: "change" },
  { code: "chg_success_rate", name: lt("نسبة نجاح التغييرات", "Change success rate"), unit: "percent", direction: "higher", target: 95, warning: 90, source: "change" },
  { code: "chg_rollback_plan", name: lt("التغييرات ذات خطة تراجع", "Changes with a rollback plan"), unit: "percent", direction: "higher", target: 100, warning: 95, source: "change" },
  { code: "chg_pir_done", name: lt("التغييرات ذات مراجعة ما بعد التنفيذ", "Changes with a post-implementation review"), unit: "percent", direction: "higher", target: 100, warning: 90, source: "change" },
  { code: "pat_within_target", name: lt("التحديثات المطبقة ضمن المدة المستهدفة", "Patches applied within target"), unit: "percent", direction: "higher", target: 95, warning: 85, source: "patch" },
  { code: "pat_mttp", name: lt("متوسط زمن تطبيق التحديثات", "Mean time to patch"), unit: "days", direction: "lower", target: 30, warning: 45, source: "patch" },
  { code: "cmdb_owner", name: lt("عناصر الإعدادات ذات مالك", "Configuration items with an owner"), unit: "percent", direction: "higher", target: 100, warning: 95, source: "ci" },
  { code: "cmdb_reconciled", name: lt("عناصر الإعدادات المطابقة حديثًا", "Configuration items recently reconciled"), unit: "percent", direction: "higher", target: 90, warning: 75, source: "ci" },
  { code: "cmdb_services_mapped", name: lt("الخدمات الحرجة المرسومة اعتمادياتها", "Critical services with mapped dependencies"), unit: "percent", direction: "higher", target: 100, warning: 90, source: "ci" },
  { code: "sla_met", name: lt("مهل الخدمة المحققة لكل خدمة", "SLAs met per service"), unit: "percent", direction: "higher", target: 95, warning: 90, source: "sla" },
];

/** KPIs computed from the current state of the CMDB, which has no history: only the month in progress can be measured. */
export const SNAPSHOT_KPIS: ReadonlySet<string> = new Set(["cmdb_owner", "cmdb_reconciled", "cmdb_services_mapped"]);

export type KpiStatus = "met" | "warning" | "missed" | "no_target" | "no_data";

/** Where a value stands against its target and warning threshold. */
export function kpiStatus(
  def: { direction: KpiDirection; target: number | null; warning: number | null },
  value: number | null,
): KpiStatus {
  if (value === null) return "no_data";
  if (def.target === null) return "no_target";
  const better = (a: number, b: number) => (def.direction === "higher" ? a >= b : a <= b);
  if (better(value, def.target)) return "met";
  if (def.warning !== null && better(value, def.warning)) return "warning";
  return "missed";
}

/** A calendar month in the tenant's time zone, as instants (stored as its first and last dates). */
export function monthPeriod(year: number, month: number, timeZone: string): Period {
  const first = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}-01`;
  const next = month === 12 ? first(year + 1, 1) : first(year, month + 1);
  return { start: zonedInstant(first(year, month), 0, timeZone), end: zonedInstant(next, 0, timeZone) };
}

/** "2027-03" → year and month. */
export function parseMonth(value: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : null;
}
