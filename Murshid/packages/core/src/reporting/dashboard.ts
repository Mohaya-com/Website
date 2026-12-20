import type { Tx } from "@murshid/db";
import { localDate, type LocalizedText } from "@murshid/shared";
import { aggregate, liveControls, toControlLevels, type AggregateResult, type LiveControl } from "../assessment";
import { hasPermission, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { kpiViewsIn, monthRef, slaReportIn, type KpiStatus, type KpiUnit, type SlaReport } from "../itsm";
import { levelOn, plannedCurve, planStatus, type CurvePoint } from "./planned";
import { computeRollup, rollupSeries, type RollupPoint, type RollupRow } from "./rollup";

/**
 * The board dashboard (PLAN 5.1): maturity by framework, domain, department and person; planned
 * versus actual against the approved roadmap; task progress and overdue work; SLA and KPIs.
 * Trends come from the daily rollups (pre-aggregated); today's figures come from today's rollup
 * rows, or are counted live when the worker hasn't written them yet.
 */

export interface FrameworkPlan {
  roadmapId: string;
  start: string;
  deadline: string;
  planned: CurvePoint[];
  /** One point a day: the last framework snapshot of the day, then today's live level. */
  actual: CurvePoint[];
  plannedToday: number | null;
  status: "ahead" | "on_track" | "behind" | "unknown";
}

export interface FrameworkMaturity {
  id: string;
  code: string;
  name: LocalizedText;
  overall: AggregateResult;
  domains: Array<{ id: string; code: string; title: LocalizedText; aggregate: AggregateResult }>;
  plan: FrameworkPlan | null;
}

export interface GroupMaturity {
  id: string;
  name: LocalizedText | string;
  aggregate: AggregateResult;
  openTasks: number;
  overdueTasks: number;
}

export interface KpiSummary {
  code: string;
  name: LocalizedText;
  unit: KpiUnit;
  target: number | null;
  value: number | null;
  status: KpiStatus;
  series: Array<number | null>;
}

export interface BoardDashboard {
  asOf: string;
  month: string;
  frameworks: FrameworkMaturity[];
  departments: GroupMaturity[];
  people: GroupMaturity[];
  tasks: {
    open: number;
    overdue: number;
    /** Tasks whose due date has passed (cancelled left out), and how many of them are done. */
    dueToDate: number;
    doneOfDue: number;
    trend: { open: RollupPoint[]; overdue: RollupPoint[]; done: RollupPoint[] };
  };
  itsm: {
    incidentsOpen: number;
    slaBreachedOpen: number;
    evidenceAwaiting: number;
    sla: SlaReport["totals"] | null;
    kpis: KpiSummary[] | null;
  };
}

const TREND_DAYS = 30;
const PEOPLE = 10;

/** Today's rollup rows, or a live count when the worker hasn't written them yet. */
async function todaysRollup(tx: Tx, timeZone: string, today: string, now: Date): Promise<RollupRow[]> {
  const stored = await tx.dailyRollup.findMany({ where: { day: new Date(`${today}T00:00:00Z`) } });
  if (stored.length) return stored.map((r) => ({ metric: r.metric as RollupRow["metric"], dimension: r.dimension as RollupRow["dimension"], dimensionId: r.dimensionId, value: r.value }));
  return computeRollup(tx, timeZone, now);
}

function figure(rows: readonly RollupRow[], metric: RollupRow["metric"], dimension: RollupRow["dimension"], id: string): number {
  return rows.find((r) => r.metric === metric && r.dimension === dimension && r.dimensionId === id)?.value ?? 0;
}

export async function frameworkPlan(tx: Tx, ctx: RequestContext, frameworkId: string, live: LiveControl[], today: string, overall: AggregateResult): Promise<FrameworkPlan | null> {
  const roadmap = await tx.roadmap.findFirst({
    where: { status: { in: ["active", "approved"] }, goal: { frameworkIds: { has: frameworkId } } },
    orderBy: [{ status: "asc" }, { version: "desc" }],
    include: { goal: { select: { deadline: true, createdAt: true } }, phases: { include: { milestones: true } } },
  });
  if (!roadmap) return null;
  const startedAt = roadmap.approvedAt ?? roadmap.goal.createdAt;
  const tz = ctx.settings.timeZone;
  const start = localDate(startedAt, tz);
  const snapshots = await tx.maturitySnapshot.findMany({
    where: { frameworkId, scope: { in: ["control", "framework"] } },
    orderBy: { takenAt: "asc" },
    select: { scope: true, scopeId: true, level: true, takenAt: true },
  });
  // Each control's level when the roadmap was approved: its last snapshot by then, else its
  // first one after, else its live level.
  const baseline = new Map<string, number | null>();
  for (const s of snapshots) {
    if (s.scope !== "control") continue;
    if (s.takenAt <= startedAt || !baseline.has(s.scopeId)) baseline.set(s.scopeId, s.level);
  }
  const weights = toControlLevels(live, ctx.settings);
  const planned = plannedCurve(
    live.map((c, i) => ({ controlId: c.controlId, baseline: baseline.has(c.controlId) ? baseline.get(c.controlId)! : c.level, target: c.target, weight: weights[i]!.weight })),
    roadmap.phases.flatMap((p) => p.milestones).map((m) => ({ dueDate: m.dueDate.toISOString().slice(0, 10), targetLevels: (m.targetLevels ?? {}) as Record<string, number> })),
    start,
    ctx.settings.maturity.aggregation,
  );
  const daily = new Map<string, number | null>();
  for (const s of snapshots) {
    const d = localDate(s.takenAt, tz);
    if (s.scope === "framework" && d >= start && d < today) daily.set(d, s.level);
  }
  daily.set(today, overall.level);
  const plannedToday = levelOn(planned, today);
  return {
    roadmapId: roadmap.id,
    start,
    deadline: roadmap.goal.deadline.toISOString().slice(0, 10),
    planned,
    actual: [...daily].map(([date, level]) => ({ date, level })),
    plannedToday,
    status: planStatus(plannedToday, overall.level),
  };
}

function groupBy(live: readonly LiveControl[], key: (c: LiveControl) => string | null): Map<string, LiveControl[]> {
  const out = new Map<string, LiveControl[]>();
  for (const c of live) {
    const k = key(c);
    if (!k) continue;
    out.set(k, [...(out.get(k) ?? []), c]);
  }
  return out;
}

export async function boardDashboardIn(tx: Tx, ctx: RequestContext, now: Date): Promise<BoardDashboard> {
  const tz = ctx.settings.timeZone;
  const today = localDate(now, tz);
  const month = today.slice(0, 7);
  const method = ctx.settings.maturity.aggregation;
  const frameworkIds = (await tx.controlStatus.findMany({ distinct: ["frameworkId"], select: { frameworkId: true } })).map((f) => f.frameworkId);
  const frameworkRows = frameworkIds.length
    ? await tx.framework.findMany({
        where: { id: { in: frameworkIds } },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, domains: { orderBy: { sortOrder: "asc" }, select: { id: true, code: true, title: true } } },
      })
    : [];
  const allLive: LiveControl[] = [];
  const frameworks: FrameworkMaturity[] = [];
  for (const f of frameworkRows) {
    const live = await liveControls(tx, ctx.settings, f.id);
    allLive.push(...live);
    const overall = aggregate(toControlLevels(live, ctx.settings), method);
    frameworks.push({
      id: f.id,
      code: f.code,
      name: f.name as LocalizedText,
      overall,
      domains: f.domains.map((d) => ({
        id: d.id,
        code: d.code,
        title: d.title as LocalizedText,
        aggregate: aggregate(toControlLevels(live.filter((c) => c.domainId === d.id), ctx.settings), method),
      })),
      plan: await frameworkPlan(tx, ctx, f.id, live, today, overall),
    });
  }

  const rollup = await todaysRollup(tx, tz, today, now);
  const byDepartment = groupBy(allLive, (c) => c.departmentId);
  const departmentNames = byDepartment.size
    ? new Map((await tx.department.findMany({ where: { id: { in: [...byDepartment.keys()] } }, select: { id: true, name: true } })).map((d) => [d.id, d.name as LocalizedText]))
    : new Map<string, LocalizedText>();
  const departments = [...byDepartment]
    .map(([id, controls]) => ({
      id,
      name: departmentNames.get(id) ?? id,
      aggregate: aggregate(toControlLevels(controls, ctx.settings), method),
      openTasks: figure(rollup, "tasks.open", "department", id),
      overdueTasks: figure(rollup, "tasks.overdue", "department", id),
    }))
    .sort((a, b) => b.aggregate.total - a.aggregate.total);
  const byOwner = groupBy(allLive, (c) => c.ownerId);
  const topOwners = [...byOwner].sort((a, b) => b[1].length - a[1].length).slice(0, PEOPLE);
  const names = await membershipNames(tx, topOwners.map(([id]) => id));
  const people = topOwners.map(([id, controls]) => ({
    id,
    name: names.get(id) ?? "",
    aggregate: aggregate(toControlLevels(controls, ctx.settings), method),
    openTasks: figure(rollup, "tasks.open", "person", id),
    overdueTasks: figure(rollup, "tasks.overdue", "person", id),
  }));

  const todayDate = new Date(`${today}T00:00:00Z`);
  const [dueToDate, doneOfDue, open, overdue, done] = await Promise.all([
    tx.task.count({ where: { status: { not: "cancelled" }, dueDate: { lt: todayDate } } }),
    tx.task.count({ where: { status: "done", dueDate: { lt: todayDate } } }),
    rollupSeries(tx, "tasks.open", "tenant", "-", today, TREND_DAYS),
    rollupSeries(tx, "tasks.overdue", "tenant", "-", today, TREND_DAYS),
    rollupSeries(tx, "tasks.done", "tenant", "-", today, TREND_DAYS),
  ]);
  // The trend ends with today's figures, stored or live.
  const withToday = (series: RollupPoint[], metric: RollupRow["metric"]) => [...series.filter((p) => p.day !== today), { day: today, value: figure(rollup, metric, "tenant", "-") }];

  const kpiRead = hasPermission(ctx, "kpi:read");
  const [sla, kpis] = kpiRead ? await Promise.all([slaReportIn(tx, monthRef(month, tz), 0), kpiViewsIn(tx, month, 6)]) : [null, null];
  return {
    asOf: today,
    month,
    frameworks,
    departments,
    people,
    tasks: {
      open: figure(rollup, "tasks.open", "tenant", "-"),
      overdue: figure(rollup, "tasks.overdue", "tenant", "-"),
      dueToDate,
      doneOfDue,
      trend: { open: withToday(open, "tasks.open"), overdue: withToday(overdue, "tasks.overdue"), done: withToday(done, "tasks.done") },
    },
    itsm: {
      incidentsOpen: figure(rollup, "incidents.open", "tenant", "-"),
      slaBreachedOpen: figure(rollup, "sla.breached_open", "tenant", "-"),
      evidenceAwaiting: figure(rollup, "evidence.awaiting", "tenant", "-"),
      sla: sla?.totals ?? null,
      kpis:
        kpis?.map((k) => ({
          code: k.code,
          name: k.name,
          unit: k.unit,
          target: k.target,
          value: k.current.value,
          status: k.current.status,
          series: k.series.map((p) => p.value),
        })) ?? null,
    },
  };
}

export async function boardDashboard(ctx: RequestContext, now: Date = new Date()): Promise<BoardDashboard> {
  requirePermission(ctx, "report:read");
  return withContext(ctx, (tx) => boardDashboardIn(tx, ctx, now));
}
