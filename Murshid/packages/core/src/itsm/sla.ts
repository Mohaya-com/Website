import { withTenant, type Tx } from "@murshid/db";
import {
  elapsedMinutes,
  evaluateTimer,
  itsmRef,
  newId,
  pauseTimer,
  reopenTimer,
  resumeTimer,
  startTimer,
  stopTimer,
  usedShare,
  type CalendarSpec,
  type ItsmRecordType,
  type LocalizedText,
  type RiskHistory,
  type TimerState,
} from "@murshid/shared";
import { addBusinessMinutes } from "@murshid/shared";
import { notify } from "../notifications";
import { groupMemberIds, logActivity, systemContext, tenantSettings } from "./common";

/**
 * SLA service (PLAN 4.1, docs/ARCHITECTURE.md §11). Records call `startSla` when they are
 * created and `syncSla` after every status change; the worker's `sweepSla` marks timers at risk
 * and breached once each and tells the assignee and the group's leads.
 */

type CalendarRow = { timeZone: string; workweek: number[]; dayStart: number; dayEnd: number; holidays: unknown };
type PolicyRow = {
  id: string;
  code: string;
  name: unknown;
  responseMinutes: number | null;
  resolutionMinutes: number;
  pauseStatuses: string[];
  priorities: number[];
  serviceIds: string[];
  itemCodes: string[];
  calendar: CalendarRow | null;
};

export function calendarSpec(cal: CalendarRow | null): CalendarSpec | null {
  if (!cal) return null;
  const holidays = Array.isArray(cal.holidays)
    ? cal.holidays.map((h) => (typeof h === "string" ? h : (h as { date?: unknown })?.date)).filter((d): d is string => typeof d === "string")
    : [];
  return { timeZone: cal.timeZone, workweek: cal.workweek, dayStart: cal.dayStart, dayEnd: cal.dayEnd, holidays };
}

export interface SlaSubject {
  recordType: ItsmRecordType;
  recordId: string;
  priority?: number | null;
  serviceId?: string | null;
  itemCode?: string | null;
  status: string;
}

/** The first active policy, by position, whose conditions match the record. */
export async function choosePolicy(tx: Tx, s: Omit<SlaSubject, "recordId" | "status">): Promise<PolicyRow | null> {
  const policies = await tx.slaPolicy.findMany({
    where: { recordType: s.recordType, isActive: true },
    include: { calendar: true },
    orderBy: [{ position: "asc" }, { code: "asc" }],
  });
  return (
    policies.find(
      (p) =>
        (!p.priorities.length || (s.priority != null && p.priorities.includes(s.priority))) &&
        (!p.serviceIds.length || (!!s.serviceId && p.serviceIds.includes(s.serviceId))) &&
        (!p.itemCodes.length || (!!s.itemCode && p.itemCodes.includes(s.itemCode))),
    ) ?? null
  );
}

type TimerRow = Awaited<ReturnType<typeof timersOf>>[number];

async function timersOf(tx: Tx, recordType: ItsmRecordType, recordId: string) {
  return tx.slaTimer.findMany({
    where: { recordType, recordId },
    include: { policy: { include: { calendar: true } } },
    orderBy: { kind: "asc" },
  });
}

function stateOf(row: Omit<TimerRow, "policy">): TimerState {
  return {
    targetMinutes: row.targetMinutes,
    startedAt: row.startedAt,
    pausedMinutes: row.pausedMinutes,
    pausedAt: row.pausedAt,
    stoppedAt: row.stoppedAt,
    breachAt: row.breachAt,
    elapsedMinutes: row.elapsedMinutes,
    breached: row.breached,
    breachedAt: row.breachedAt,
    atRisk: row.atRisk,
    atRiskAt: row.atRiskAt,
  };
}

function same(a: TimerState, b: TimerState): boolean {
  return (Object.keys(a) as Array<keyof TimerState>).every((k) => {
    const x = a[k];
    const y = b[k];
    return x instanceof Date && y instanceof Date ? x.getTime() === y.getTime() : x === y;
  });
}

async function writeState(tx: Tx, id: string, before: TimerState, after: TimerState): Promise<void> {
  if (same(before, after)) return;
  await tx.slaTimer.update({ where: { id }, data: { ...after } });
}

/** Starts the response and resolution clocks of a new record (no-op without a matching policy). */
export async function startSla(tx: Tx, tenantId: string, s: SlaSubject, at: Date = new Date()): Promise<number> {
  const policy = await choosePolicy(tx, s);
  if (!policy) return 0;
  const cal = calendarSpec(policy.calendar);
  const kinds: Array<["response" | "resolution", number]> = [];
  if (policy.responseMinutes) kinds.push(["response", policy.responseMinutes]);
  kinds.push(["resolution", policy.resolutionMinutes]);
  let created = 0;
  for (const [kind, target] of kinds) {
    let state = startTimer(target, at, cal);
    if (policy.pauseStatuses.includes(s.status)) state = pauseTimer(state, at);
    const res = await tx.slaTimer.createMany({
      data: [{ id: newId(), tenantId, recordType: s.recordType, recordId: s.recordId, policyId: policy.id, kind, ...state }],
      skipDuplicates: true,
    });
    created += res.count;
  }
  return created;
}

export interface SlaEvent {
  status: string;
  /** The record was responded to (stops the response clock). */
  responded?: boolean;
  /** The record was resolved or fulfilled (stops both clocks). */
  resolved?: boolean;
  /** A resolved record was reopened (restarts the resolution clock). */
  reopened?: boolean;
  /** The record was cancelled (stops both clocks without counting a breach). */
  cancelled?: boolean;
}

/** Applies a status change to a record's clocks: pause, resume, stop or reopen. */
export async function syncSla(tx: Tx, recordType: ItsmRecordType, recordId: string, event: SlaEvent, at: Date = new Date()): Promise<void> {
  for (const row of await timersOf(tx, recordType, recordId)) {
    const cal = calendarSpec(row.policy.calendar);
    const before = stateOf(row);
    let next = before;
    if (event.cancelled) {
      next = before.stoppedAt ? before : { ...stopTimer(before, at, cal), breached: before.breached, breachedAt: before.breachedAt };
    } else if (event.reopened && row.kind === "resolution") {
      next = reopenTimer(before, at, cal);
    } else if (event.resolved || (event.responded && row.kind === "response")) {
      next = stopTimer(before, at, cal);
    } else if (!before.stoppedAt) {
      next = row.policy.pauseStatuses.includes(event.status) ? pauseTimer(before, at) : resumeTimer(before, at, cal);
    }
    await writeState(tx, row.id, before, next);
  }
}

/**
 * Re-targets running clocks after the priority (or service) changes. The clock keeps its start
 * and pauses; only the policy and target change. A clock already breached stays breached.
 */
export async function retargetSla(tx: Tx, tenantId: string, s: SlaSubject, at: Date = new Date()): Promise<void> {
  const policy = await choosePolicy(tx, s);
  const rows = await timersOf(tx, s.recordType, s.recordId);
  if (!rows.length) {
    await startSla(tx, tenantId, s, at);
    return;
  }
  if (!policy) return;
  const cal = calendarSpec(policy.calendar);
  for (const row of rows) {
    if (row.stoppedAt) continue;
    const target = row.kind === "response" ? policy.responseMinutes : policy.resolutionMinutes;
    if (!target) continue;
    const before = stateOf(row);
    const next: TimerState = {
      ...before,
      targetMinutes: target,
      breachAt: before.pausedAt || before.breached ? before.breachAt : addBusinessMinutes(before.startedAt, target + before.pausedMinutes, cal),
      atRisk: false,
      atRiskAt: null,
    };
    await tx.slaTimer.update({ where: { id: row.id }, data: { ...next, policyId: policy.id } });
  }
}

export interface SlaClockView {
  kind: "response" | "resolution";
  policyCode: string;
  policyName: LocalizedText;
  targetMinutes: number;
  elapsedMinutes: number;
  remainingMinutes: number;
  share: number;
  breachAt: string | null;
  paused: boolean;
  stopped: boolean;
  breached: boolean;
  atRisk: boolean;
  /** Round-the-clock or business hours. */
  businessHours: boolean;
}

export async function slaClocks(tx: Tx, recordType: ItsmRecordType, recordId: string, now: Date = new Date()): Promise<SlaClockView[]> {
  const rows = await timersOf(tx, recordType, recordId);
  return rows.map((row) => {
    const cal = calendarSpec(row.policy.calendar);
    const state = stateOf(row);
    const elapsed = elapsedMinutes(state, now, cal);
    return {
      kind: row.kind,
      policyCode: row.policy.code,
      policyName: row.policy.name as LocalizedText,
      targetMinutes: row.targetMinutes,
      elapsedMinutes: elapsed,
      remainingMinutes: row.targetMinutes - elapsed,
      share: usedShare(state, now, cal),
      breachAt: row.breachAt?.toISOString() ?? null,
      paused: !!row.pausedAt,
      stopped: !!row.stoppedAt,
      breached: row.breached,
      atRisk: row.atRisk,
      businessHours: !!cal,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Sweep

interface RecordInfo {
  ref: string;
  title: string;
  link: string;
  priority: number | null;
  assigneeId: string | null;
  groupId: string | null;
  /** History key: incidents by category and priority, other records by policy. */
  historyKey: string | null;
}

async function recordInfo(tx: Tx, recordType: ItsmRecordType, ids: string[]): Promise<Map<string, RecordInfo>> {
  const out = new Map<string, RecordInfo>();
  if (!ids.length) return out;
  if (recordType === "incident") {
    const rows = await tx.incident.findMany({
      where: { id: { in: ids } },
      select: { id: true, number: true, title: true, priority: true, assigneeId: true, groupId: true, category: true },
    });
    for (const r of rows)
      out.set(r.id, {
        ref: itsmRef("incident", r.number),
        title: r.title,
        link: `/itsm/incidents/${r.id}`,
        priority: r.priority,
        assigneeId: r.assigneeId,
        groupId: r.groupId,
        historyKey: `${r.category}:${r.priority}`,
      });
  } else if (recordType === "request") {
    const rows = await tx.serviceRequest.findMany({
      where: { id: { in: ids } },
      select: { id: true, number: true, assigneeId: true, groupId: true, item: { select: { name: true } } },
    });
    for (const r of rows)
      out.set(r.id, {
        ref: itsmRef("request", r.number),
        title: (r.item.name as LocalizedText).ar || (r.item.name as LocalizedText).en,
        link: `/itsm/requests/${r.id}`,
        priority: null,
        assigneeId: r.assigneeId,
        groupId: r.groupId,
        historyKey: null,
      });
  }
  return out;
}

const HISTORY_DAYS = 180;

/** Business minutes that similar records took, from clocks stopped in the last 180 days. */
async function loadHistory(tx: Tx, now: Date): Promise<Map<string, number[]>> {
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000);
  const incidents = await tx.$queryRaw<Array<{ key: string; elapsed: number }>>`
    SELECT 'incident:' || i.category || ':' || i.priority || ':' || t.kind AS key, t.elapsed_minutes AS elapsed
      FROM app.sla_timer t JOIN app.incident i ON i.id = t.record_id
     WHERE t.record_type = 'incident' AND t.stopped_at >= ${since} AND t.elapsed_minutes IS NOT NULL
       AND i.status IN ('resolved', 'closed')`;
  const others = await tx.$queryRaw<Array<{ key: string; elapsed: number }>>`
    SELECT t.record_type || ':policy:' || t.policy_id || ':' || t.kind AS key, t.elapsed_minutes AS elapsed
      FROM app.sla_timer t
     WHERE t.record_type <> 'incident' AND t.stopped_at >= ${since} AND t.elapsed_minutes IS NOT NULL`;
  const map = new Map<string, number[]>();
  for (const r of [...incidents, ...others]) {
    const list = map.get(r.key) ?? [];
    list.push(Number(r.elapsed));
    map.set(r.key, list);
  }
  return map;
}

export interface SlaSweepResult {
  evaluated: number;
  atRisk: number;
  breached: number;
}

/** Re-evaluates running clocks for one tenant. Several workers can run it at once. */
export async function sweepSla(tenantId: string, now: Date = new Date(), limit = 500): Promise<SlaSweepResult> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const result: SlaSweepResult = { evaluated: 0, atRisk: 0, breached: 0 };
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.sla_timer
         WHERE stopped_at IS NULL AND paused_at IS NULL AND NOT breached
         ORDER BY breach_at NULLS LAST LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      if (!due.length) return result;
      const settings = await tenantSettings(tx, tenantId);
      const policy = { threshold: settings.itsm.atRiskThreshold, minSamples: settings.itsm.historyMinSamples };
      const rows = await tx.slaTimer.findMany({
        where: { id: { in: due.map((d) => d.id) } },
        include: { policy: { include: { calendar: true } } },
      });
      const history = await loadHistory(tx, now);
      const infos = new Map<string, RecordInfo>();
      for (const type of [...new Set(rows.map((r) => r.recordType))]) {
        const ids = rows.filter((r) => r.recordType === type).map((r) => r.recordId);
        for (const [id, info] of await recordInfo(tx, type, ids)) infos.set(`${type}:${id}`, info);
      }
      for (const row of rows) {
        result.evaluated += 1;
        const info = infos.get(`${row.recordType}:${row.recordId}`);
        const key = info?.historyKey
          ? `${row.recordType}:${info.historyKey}:${row.kind}`
          : `${row.recordType}:policy:${row.policyId}:${row.kind}`;
        const durations = history.get(key);
        const hist: RiskHistory | undefined = durations ? { durations } : undefined;
        const before = stateOf(row);
        const res = evaluateTimer(before, now, calendarSpec(row.policy.calendar), policy, hist);
        await writeState(tx, row.id, before, res.timer);
        if (!info || (!res.becameAtRisk && !res.becameBreached)) continue;
        const event = res.becameBreached ? "breached" : "at_risk";
        if (res.becameBreached) result.breached += 1;
        else result.atRisk += 1;
        await logActivity(tx, tenantId, {
          recordType: row.recordType,
          recordId: row.recordId,
          kind: "sla",
          data: { event, clock: row.kind, reason: res.becameAtRisk, targetMinutes: row.targetMinutes },
          at: now,
        });
        const leads = await groupMemberIds(tx, info.groupId, "lead");
        await notify(tx, tenantId, {
          type: res.becameBreached ? "itsm.sla_breached" : "itsm.sla_at_risk",
          recipientIds: [info.assigneeId, ...leads],
          dedupeKey: `sla:${row.id}:${event}`,
          payload: {
            link: info.link,
            recordRef: info.ref,
            recordTitle: info.title,
            ...(info.priority ? { priority: info.priority } : {}),
            slaKind: row.kind,
          },
        });
      }
      return result;
    },
    { timeoutMs: 120_000 },
  );
}
