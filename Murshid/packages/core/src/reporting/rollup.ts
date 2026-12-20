import { withTenant, type Tx } from "@murshid/db";
import { localDate } from "@murshid/shared";
import { writeSnapshots } from "../assessment";
import { tenantSettings } from "../itsm";

/**
 * Daily rollups (docs/ARCHITECTURE.md §19): the figures dashboards chart over time, counted once
 * a day per tenant and dimension, so a trend never scans the raw tables. The worker rebuilds
 * today's rows every 15 minutes; a rebuild replaces the day's rows, so it is idempotent, and the
 * last rebuild of a day is what that day keeps. Past days are never recomputed: what was open
 * and overdue on a past day can't be recovered from current state.
 *
 * Metrics: tasks.open and tasks.overdue (by tenant, framework, department, person),
 * tasks.done (completed that day, by tenant), evidence.awaiting, incidents.open and
 * sla.breached_open (by tenant).
 */

export const ROLLUP_METRICS = ["tasks.open", "tasks.overdue", "tasks.done", "evidence.awaiting", "incidents.open", "sla.breached_open"] as const;
export type RollupMetric = (typeof ROLLUP_METRICS)[number];
export type RollupDimension = "tenant" | "framework" | "department" | "person";

export interface RollupRow {
  metric: RollupMetric;
  dimension: RollupDimension;
  dimensionId: string;
  value: number;
}

const OPEN_TASK = ["backlog", "todo", "in_progress", "blocked", "in_review"] as const;

function day(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** Today's figures (in the tenant's time zone), counted from the raw tables. */
export async function computeRollup(tx: Tx, timeZone: string, now: Date): Promise<RollupRow[]> {
  const asOf = localDate(now, timeZone);
  const [openTasks, members, doneToday, awaiting, incidents, breached] = await Promise.all([
    tx.task.findMany({ where: { status: { in: [...OPEN_TASK] } }, select: { frameworkId: true, ownerId: true, dueDate: true } }),
    tx.tenantMembership.findMany({ select: { id: true, departmentId: true } }),
    // A day is at most 14 hours either side of UTC; filter by the local date below.
    tx.task.findMany({ where: { status: "done", completedAt: { gte: new Date(now.getTime() - 2 * 86_400_000) } }, select: { completedAt: true } }),
    tx.evidence.count({ where: { status: "submitted" } }),
    tx.incident.count({ where: { status: { notIn: ["resolved", "closed", "cancelled"] } } }),
    tx.slaTimer.count({ where: { stoppedAt: null, breached: true } }),
  ]);
  const deptOf = new Map(members.map((m) => [m.id, m.departmentId]));
  const rows = new Map<string, RollupRow>();
  const add = (metric: RollupMetric, dimension: RollupDimension, dimensionId: string | null | undefined, n = 1) => {
    if (!dimensionId) return;
    const key = `${metric}|${dimension}|${dimensionId}`;
    const row = rows.get(key) ?? { metric, dimension, dimensionId, value: 0 };
    row.value += n;
    rows.set(key, row);
  };
  for (const t of openTasks) {
    const overdue = t.dueDate != null && t.dueDate < day(asOf);
    for (const metric of overdue ? (["tasks.open", "tasks.overdue"] as const) : (["tasks.open"] as const)) {
      add(metric, "tenant", "-");
      add(metric, "framework", t.frameworkId);
      add(metric, "person", t.ownerId);
      add(metric, "department", t.ownerId ? deptOf.get(t.ownerId) : null);
    }
  }
  // Every tenant metric gets a row, zero included, so charts have no holes.
  for (const metric of ["tasks.open", "tasks.overdue"] as const) if (!rows.has(`${metric}|tenant|-`)) add(metric, "tenant", "-", 0);
  add("tasks.done", "tenant", "-", doneToday.filter((t) => localDate(t.completedAt!, timeZone) === asOf).length);
  add("evidence.awaiting", "tenant", "-", awaiting);
  add("incidents.open", "tenant", "-", incidents);
  add("sla.breached_open", "tenant", "-", breached);
  return [...rows.values()];
}

/** Replaces a day's rows. The seed uses it directly to lay down reconstructed history. */
export async function writeRollup(tx: Tx, tenantId: string, date: string, rows: RollupRow[], now: Date): Promise<void> {
  await tx.dailyRollup.deleteMany({ where: { day: day(date) } });
  await tx.dailyRollup.createMany({
    data: rows.map((r) => ({ tenantId, day: day(date), metric: r.metric, dimension: r.dimension, dimensionId: r.dimensionId, value: r.value, computedAt: now })),
  });
}

/** Rebuilds one tenant's rows for today. */
export async function rebuildRollup(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant({ tenantId, actorType: "system" }, async (tx) => {
    const settings = await tenantSettings(tx, tenantId);
    const rows = await computeRollup(tx, settings.timeZone, now);
    await writeRollup(tx, tenantId, localDate(now, settings.timeZone), rows, now);
    return rows.length;
  });
}

/**
 * The nightly maturity snapshot (worker, 23:55): one framework-level row for every framework the
 * tenant has assessed, so the dashboards' actual curve has a point for each day even when no
 * control changed.
 */
export async function snapshotMaturity(tenantId: string): Promise<number> {
  return withTenant({ tenantId, actorType: "system" }, async (tx) => {
    const settings = await tenantSettings(tx, tenantId);
    const frameworks = await tx.controlStatus.findMany({ distinct: ["frameworkId"], select: { frameworkId: true } });
    let written = 0;
    for (const { frameworkId } of frameworks) written += await writeSnapshots(tx, { tenantId, settings }, frameworkId, "nightly", { controlIds: [] });
    return written;
  });
}

export interface RollupPoint {
  day: string;
  value: number;
}

/** A metric's daily series for one dimension value, oldest first, over the last `days` days. */
export async function rollupSeries(tx: Tx, metric: RollupMetric, dimension: RollupDimension, dimensionId: string, until: string, days: number): Promise<RollupPoint[]> {
  const from = new Date(day(until).getTime() - (days - 1) * 86_400_000);
  const rows = await tx.dailyRollup.findMany({
    where: { metric, dimension, dimensionId, day: { gte: from, lte: day(until) } },
    orderBy: { day: "asc" },
    select: { day: true, value: true },
  });
  return rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), value: r.value }));
}
