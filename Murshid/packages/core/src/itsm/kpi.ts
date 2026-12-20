import { withTenant, type Tx } from "@murshid/db";
import { addDays, localDate, newId, type LocalizedText, type TenantSettings } from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";
import { systemContext, tenantSettings } from "./common";
import {
  CALCULATORS,
  isCalculator,
  SNAPSHOT_KPIS,
  kpiStatus,
  monthPeriod,
  parseMonth,
  type KpiDirection,
  type KpiInputs,
  type KpiStatus,
  type KpiUnit,
  type Period,
} from "./kpi-calc";

/**
 * KPI measurements (PLAN 4.9). Loads one month's ITSM records, runs the tenant's active
 * calculators and stores each result with its numerator and denominator, so a reviewer can redo
 * the arithmetic. A value entered by hand is never overwritten by a recalculation.
 */

const DAY = 86_400_000;

/** A month as stored on measurements and packages: its first and last local dates. */
export interface MonthRef {
  key: string;
  year: number;
  month: number;
  period: Period;
  firstDate: string;
  lastDate: string;
}

export function monthRef(value: string, timeZone: string): MonthRef {
  const parsed = parseMonth(value);
  if (!parsed) throw new ValidationError("Use a month like 2027-03", { field: "month" });
  const period = monthPeriod(parsed.year, parsed.month, timeZone);
  const firstDate = `${value}-01`;
  const next = parsed.month === 12 ? `${parsed.year + 1}-01-01` : `${parsed.year}-${String(parsed.month + 1).padStart(2, "0")}-01`;
  return { key: value, ...parsed, period, firstDate, lastDate: addDays(next, -1) };
}

/** The month before the one containing `now`, in the tenant's time zone. */
export function previousMonth(now: Date, timeZone: string): string {
  const [y, m] = localDate(now, timeZone).split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** Loads the records the calculators need for one period (inside a tenant transaction). */
export async function loadKpiInputs(tx: Tx, period: Period, settings: TenantSettings): Promise<KpiInputs> {
  const { start, end } = period;
  const inPeriod = { gte: start, lt: end };
  const [incidents, timers, problems, knownErrors, changes, patches, cis] = await Promise.all([
    tx.incident.findMany({
      where: { openedAt: { lt: end }, OR: [{ openedAt: { gte: start } }, { resolvedAt: { gte: start } }, { resolvedAt: null }] },
      select: { id: true, priority: true, openedAt: true, respondedAt: true, resolvedAt: true, major: true, pirCompletedAt: true, problemId: true, status: true, serviceId: true },
    }),
    tx.slaTimer.findMany({ where: { stoppedAt: inPeriod }, select: { recordType: true, recordId: true, kind: true, stoppedAt: true, breached: true } }),
    tx.problem.findMany({
      // Spelled with explicit nulls: NOT (closed_at < start) is NULL, so false, for an open problem.
      where: { openedAt: { lt: end }, AND: [{ OR: [{ closedAt: null }, { closedAt: { gte: start } }] }, { OR: [{ resolvedAt: null }, { resolvedAt: { gte: start } }] }] },
      select: { openedAt: true, status: true, resolvedAt: true, closedAt: true },
    }),
    tx.knownError.findMany({ where: { publishedAt: inPeriod }, select: { publishedAt: true } }),
    tx.changeRequest.findMany({
      where: { OR: [{ submittedAt: inPeriod }, { actualStart: inPeriod }, { closedAt: inPeriod }] },
      select: {
        type: true,
        status: true,
        submittedAt: true,
        actualStart: true,
        closedAt: true,
        outcome: true,
        rollbackPlan: true,
        pirCompletedAt: true,
        approvals: { where: { decision: "approve", role: { in: ["cab", "ecab", "change_manager"] } }, select: { id: true }, take: 1 },
      },
    }),
    tx.patch.findMany({
      where: { OR: [{ targetDate: { gte: addUtcDays(start, -1), lt: addUtcDays(end, 1) } }, { completedAt: inPeriod }] },
      select: { severity: true, releasedAt: true, targetDate: true, completedAt: true, status: true },
    }),
    tx.configurationItem.findMany({
      select: {
        ciClass: true,
        criticality: true,
        status: true,
        ownerId: true,
        lastReconciledAt: true,
        _count: { select: { outgoing: { where: { type: { in: ["depends_on", "runs_on"] } } } } },
      },
    }),
  ]);

  // Clocks need the record's service and whether the record was cancelled.
  const incidentIds = timers.filter((t) => t.recordType === "incident").map((t) => t.recordId);
  const requestIds = timers.filter((t) => t.recordType === "request").map((t) => t.recordId);
  const [timerIncidents, timerRequests] = await Promise.all([
    incidentIds.length ? tx.incident.findMany({ where: { id: { in: incidentIds } }, select: { id: true, serviceId: true, status: true } }) : [],
    requestIds.length ? tx.serviceRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, status: true } }) : [],
  ]);
  const serviceIds = [...new Set(timerIncidents.map((i) => i.serviceId).filter((s): s is string => !!s))];
  const services = serviceIds.length ? await tx.configurationItem.findMany({ where: { id: { in: serviceIds } }, select: { id: true, name: true } }) : [];
  const serviceName = new Map(services.map((s) => [s.id, s.name]));
  const incidentOf = new Map(timerIncidents.map((i) => [i.id, i]));
  const requestOf = new Map(timerRequests.map((r) => [r.id, r]));

  return {
    period,
    reconcileFreshDays: settings.itsm.reconcileFreshDays,
    incidents: incidents.map((i) => ({ ...i })),
    timers: timers.map((t) => {
      const inc = t.recordType === "incident" ? incidentOf.get(t.recordId) : undefined;
      const req = t.recordType === "request" ? requestOf.get(t.recordId) : undefined;
      const status = inc?.status ?? req?.status;
      return {
        recordType: t.recordType,
        kind: t.kind as "response" | "resolution",
        stoppedAt: t.stoppedAt,
        breached: t.breached,
        serviceId: inc?.serviceId ?? null,
        serviceName: inc?.serviceId ? (serviceName.get(inc.serviceId) ?? null) : t.recordType === "request" ? "service_requests" : null,
        cancelled: status === "cancelled" || status === "rejected",
      };
    }),
    problems,
    knownErrors,
    changes: changes.map((c) => ({
      type: c.type,
      status: c.status,
      submittedAt: c.submittedAt,
      actualStart: c.actualStart,
      closedAt: c.closedAt,
      outcome: c.outcome,
      hasRollbackPlan: !!c.rollbackPlan?.trim(),
      pirCompletedAt: c.pirCompletedAt,
      cabApproved: c.approvals.length > 0,
    })),
    patches,
    cis: cis.map((c) => ({ ciClass: c.ciClass, criticality: c.criticality, status: c.status, ownerId: c.ownerId, lastReconciledAt: c.lastReconciledAt, dependencies: c._count.outgoing })),
  } as KpiInputs;
}

function addUtcDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY);
}

export interface ComputedKpi {
  code: string;
  value: number | null;
  status: KpiStatus;
}

/** Computes and stores every calculated KPI for a month (inside a tenant transaction). */
export async function computeKpisIn(tx: Tx, tenantId: string, month: MonthRef, now: Date = new Date()): Promise<ComputedKpi[]> {
  const settings = await tenantSettings(tx, tenantId);
  const defs = await tx.kpiDefinition.findMany({ where: { isActive: true, calculator: { not: null } } });
  if (!defs.length) return [];
  // The month in progress is measured up to now: a patch due next week is not late yet, and an
  // open problem's age is its age today.
  const { start, end } = month.period;
  const current = now.getTime() >= start.getTime() && now.getTime() < end.getTime();
  const inputs = await loadKpiInputs(tx, current ? { start, end: now } : month.period, settings);
  const out: ComputedKpi[] = [];
  const periodStart = new Date(`${month.firstDate}T00:00:00Z`);
  for (const def of defs) {
    if (!isCalculator(def.calculator)) continue;
    const existing = await tx.kpiMeasurement.findUnique({ where: { kpiId_periodStart: { kpiId: def.id, periodStart } } });
    // Snapshot KPIs read the CMDB as it is now, so a past month keeps the value it had when its
    // month ended (or none, if nothing measured it then).
    if (SNAPSHOT_KPIS.has(def.calculator) && now.getTime() >= end.getTime()) {
      const value = existing?.value ?? null;
      out.push({ code: def.code, value, status: kpiStatus(def as { direction: KpiDirection; target: number | null; warning: number | null }, value) });
      continue;
    }
    const result = CALCULATORS[def.calculator](inputs);
    if (existing?.source === "manual") {
      out.push({ code: def.code, value: existing.value, status: kpiStatus(def as { direction: KpiDirection; target: number | null; warning: number | null }, existing.value) });
      continue;
    }
    const data = {
      value: result.value,
      numerator: result.numerator,
      denominator: result.denominator,
      details: (result.details ?? undefined) as object | undefined,
      computedAt: now,
    };
    if (existing) await tx.kpiMeasurement.update({ where: { id: existing.id }, data });
    else
      await tx.kpiMeasurement.create({
        data: { id: newId(), tenantId, kpiId: def.id, periodStart, periodEnd: new Date(`${month.lastDate}T00:00:00Z`), source: "auto", ...data },
      });
    out.push({ code: def.code, value: result.value, status: kpiStatus(def as { direction: KpiDirection; target: number | null; warning: number | null }, result.value) });
  }
  return out;
}

/** Worker entry point: computes a tenant's KPIs for a month ("2027-03"). */
export async function computeKpis(tenantId: string, month: string, now: Date = new Date()): Promise<ComputedKpi[]> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => computeKpisIn(tx, tenantId, monthRef(month, (await tenantSettings(tx, tenantId)).timeZone), now),
    { timeoutMs: 120_000 },
  );
}

/** Recalculates a month on request (after late changes to the records). */
export async function recalculateKpis(ctx: RequestContext, month: string, now: Date = new Date()): Promise<ComputedKpi[]> {
  requirePermission(ctx, "kpi:manage");
  return withContext(ctx, (tx) => computeKpisIn(tx, ctx.tenantId, monthRef(month, ctx.settings.timeZone), now), { timeoutMs: 120_000 });
}

/** Records a value by hand (KPIs without a calculator, or a corrected value with a note). */
export async function recordKpiValue(ctx: RequestContext, kpiId: string, month: string, value: number, note: string): Promise<void> {
  requirePermission(ctx, "kpi:manage");
  if (!Number.isFinite(value)) throw new ValidationError("Enter a number", { field: "value" });
  if (note.trim().length < 10) throw new ValidationError("Say where the value comes from (10 characters or more)", { field: "note" });
  const ref = monthRef(month, ctx.settings.timeZone);
  await withContext(
    ctx,
    async (tx) => {
      const def = await tx.kpiDefinition.findUnique({ where: { id: kpiId } });
      if (!def) throw new NotFoundError("KPI");
      const periodStart = new Date(`${ref.firstDate}T00:00:00Z`);
      const data = { value, numerator: null, denominator: null, source: "manual", details: { note: note.trim(), by: ctx.membershipId }, computedAt: new Date() };
      await tx.kpiMeasurement.upsert({
        where: { kpiId_periodStart: { kpiId, periodStart } },
        create: { id: newId(), tenantId: ctx.tenantId, kpiId, periodStart, periodEnd: new Date(`${ref.lastDate}T00:00:00Z`), ...data },
        update: data,
      });
    },
    { reason: note.trim() },
  );
}

export interface KpiPoint {
  month: string;
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  status: KpiStatus;
  source: string;
  details: Record<string, unknown> | null;
}

export interface KpiView {
  id: string;
  code: string;
  name: LocalizedText;
  unit: KpiUnit;
  direction: KpiDirection;
  target: number | null;
  warning: number | null;
  automatic: boolean;
  controls: Array<{ id: string; code: string; frameworkCode: string }>;
  /** Oldest first; one point per month, null value when not measured. */
  series: KpiPoint[];
  current: KpiPoint;
}

function monthsBack(month: string, count: number): string[] {
  const p = parseMonth(month)!;
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const idx = p.year * 12 + (p.month - 1) - i;
    out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`);
  }
  return out;
}

async function kpiViews(tx: Tx, where: { controlId?: string }, month: string, months: number): Promise<KpiView[]> {
  const keys = monthsBack(month, months);
  const defs = await tx.kpiDefinition.findMany({
    where: { isActive: true, ...(where.controlId ? { controls: { some: { controlId: where.controlId } } } : {}) },
    include: {
      controls: { include: { control: { select: { id: true, code: true, framework: { select: { code: true } } } } } },
      measurements: { where: { periodStart: { gte: new Date(`${keys[0]}-01T00:00:00Z`), lte: new Date(`${month}-01T00:00:00Z`) } } },
    },
    orderBy: { code: "asc" },
  });
  return defs.map((d) => {
    const def = { direction: d.direction as KpiDirection, target: d.target, warning: d.warning };
    const series = keys.map((key) => {
      const m = d.measurements.find((x) => x.periodStart.toISOString().slice(0, 7) === key);
      return {
        month: key,
        value: m?.value ?? null,
        numerator: m?.numerator ?? null,
        denominator: m?.denominator ?? null,
        status: kpiStatus(def, m?.value ?? null),
        source: m?.source ?? "auto",
        details: (m?.details as Record<string, unknown> | null) ?? null,
      };
    });
    return {
      id: d.id,
      code: d.code,
      name: d.name as LocalizedText,
      unit: d.unit as KpiUnit,
      direction: def.direction,
      target: d.target,
      warning: d.warning,
      automatic: !!d.calculator,
      controls: d.controls.map((c) => ({ id: c.control.id, code: c.control.code, frameworkCode: c.control.framework.code })).sort((a, b) => a.code.localeCompare(b.code)),
      series,
      current: series[series.length - 1]!,
    };
  });
}

/** For reports that already hold a transaction and check their own permission. */
export function kpiViewsIn(tx: Tx, month: string, months: number): Promise<KpiView[]> {
  return kpiViews(tx, {}, month, months);
}

/** Every active KPI with the last `months` months, ending at `month`. */
export async function kpiDashboard(ctx: RequestContext, month: string, months = 6): Promise<KpiView[]> {
  requirePermission(ctx, "kpi:read");
  monthRef(month, ctx.settings.timeZone);
  return withContext(ctx, (tx) => kpiViews(tx, {}, month, Math.min(Math.max(months, 1), 24)));
}

/** The KPIs that measure a control, for the control's page. */
export async function controlKpis(ctx: RequestContext, controlId: string, month: string, months = 6): Promise<KpiView[]> {
  requirePermission(ctx, "kpi:read");
  monthRef(month, ctx.settings.timeZone);
  return withContext(ctx, (tx) => kpiViews(tx, { controlId }, month, Math.min(Math.max(months, 1), 24)));
}
