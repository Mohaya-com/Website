import { buildWorkbook } from "@murshid/integrations";
import { itsmRef, type ItsmRecordType, type LocalizedText } from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";
import type { Tx } from "@murshid/db";
import { monthRef, type MonthRef } from "./kpi";

/**
 * The monthly SLA report (PLAN 4.1): every clock that stopped in the month, per policy and kind,
 * with the share met, plus the clocks still running that had already breached at month end. The
 * definition matches the `sla_met` KPI: clocks of cancelled or rejected records are left out.
 */

export interface SlaReportRow {
  policyId: string;
  policyCode: string;
  policyName: LocalizedText;
  recordType: ItsmRecordType;
  kind: "response" | "resolution";
  stopped: number;
  met: number;
  breached: number;
  /** % met of the clocks stopped in the month; null without any. */
  compliance: number | null;
  /** Average business minutes used by the stopped clocks. */
  avgMinutes: number | null;
  targetMinutes: number;
  /** Clocks still running at month end that had already breached. */
  openBreached: number;
}

export interface SlaBreachRow {
  ref: string;
  recordType: ItsmRecordType;
  recordId: string;
  title: string;
  priority: number | null;
  kind: "response" | "resolution";
  policyCode: string;
  breachedAt: string | null;
  stoppedAt: string | null;
}

export interface SlaReport {
  month: string;
  rows: SlaReportRow[];
  breaches: SlaBreachRow[];
  totals: { stopped: number; met: number; breached: number; compliance: number | null; openBreached: number };
}

const REF_KIND: Partial<Record<ItsmRecordType, "incident" | "request" | "problem" | "change">> = {
  incident: "incident",
  request: "request",
  problem: "problem",
  change: "change",
};

function pct(n: number, d: number): number | null {
  return d ? Math.round((n / d) * 1000) / 10 : null;
}

export async function slaReport(ctx: RequestContext, month: string, maxBreaches = 500): Promise<SlaReport> {
  requirePermission(ctx, "kpi:read");
  const m = monthRef(month, ctx.settings.timeZone);
  return withContext(ctx, (tx) => slaReportIn(tx, m, maxBreaches));
}

/** For reports that already hold a transaction and check their own permission. */
export async function slaReportIn(tx: Tx, m: MonthRef, maxBreaches = 500): Promise<SlaReport> {
  const { start, end } = m.period;
  {
    const timers = await tx.slaTimer.findMany({
      where: {
        OR: [
          { stoppedAt: { gte: start, lt: end } },
          { stoppedAt: null, breached: true, breachedAt: { lt: end } },
          { stoppedAt: { gte: end }, breached: true, breachedAt: { lt: end } },
        ],
      },
      include: { policy: { select: { id: true, code: true, name: true, position: true } } },
      orderBy: [{ breachedAt: "asc" }],
    });
    const ids = (type: ItsmRecordType) => [
      ...new Set(timers.filter((t) => t.recordType === type).map((t) => t.recordId)),
    ];
    const [incidents, requests] = await Promise.all([
      tx.incident.findMany({
        where: { id: { in: ids("incident") } },
        select: { id: true, number: true, title: true, priority: true, status: true },
      }),
      tx.serviceRequest.findMany({
        where: { id: { in: ids("request") } },
        select: { id: true, number: true, status: true, item: { select: { name: true } } },
      }),
    ]);
    const records = new Map<
      string,
      { number: number; title: string; priority: number | null; status: string }
    >();
    for (const r of incidents) records.set(r.id, r);
    for (const r of requests)
      records.set(r.id, {
        number: r.number,
        title: (r.item.name as LocalizedText).en,
        priority: null,
        status: r.status,
      });

    const groups = new Map<string, SlaReportRow & { minutes: number[] }>();
    const breaches: SlaBreachRow[] = [];
    for (const t of timers) {
      const record = records.get(t.recordId);
      if (record && (record.status === "cancelled" || record.status === "rejected")) continue;
      const kind = t.kind as "response" | "resolution";
      const key = `${t.policyId}:${kind}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          policyId: t.policy.id,
          policyCode: t.policy.code,
          policyName: t.policy.name as LocalizedText,
          recordType: t.recordType,
          kind,
          stopped: 0,
          met: 0,
          breached: 0,
          compliance: null,
          avgMinutes: null,
          targetMinutes: t.targetMinutes,
          openBreached: 0,
          minutes: [],
        };
        groups.set(key, g);
      }
      const stoppedIn = !!t.stoppedAt && t.stoppedAt >= start && t.stoppedAt < end;
      if (stoppedIn) {
        g.stopped++;
        if (t.breached) g.breached++;
        else g.met++;
        if (t.elapsedMinutes != null) g.minutes.push(t.elapsedMinutes);
      } else {
        g.openBreached++;
      }
      if (t.breached && breaches.length < maxBreaches) {
        const refKind = REF_KIND[t.recordType];
        breaches.push({
          ref: record && refKind ? itsmRef(refKind, record.number) : t.recordId.slice(0, 8),
          recordType: t.recordType,
          recordId: t.recordId,
          title: record?.title ?? "",
          priority: record?.priority ?? null,
          kind,
          policyCode: t.policy.code,
          breachedAt: t.breachedAt?.toISOString() ?? null,
          stoppedAt: stoppedIn ? (t.stoppedAt?.toISOString() ?? null) : null,
        });
      }
    }
    const positions = new Map(timers.map((t) => [t.policyId, t.policy.position]));
    const rows = [...groups.values()]
      .map(({ minutes, ...g }) => ({
        ...g,
        compliance: pct(g.met, g.stopped),
        avgMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
      }))
      .sort(
        (a, b) =>
          (positions.get(a.policyId) ?? 0) - (positions.get(b.policyId) ?? 0) ||
          a.policyCode.localeCompare(b.policyCode) ||
          a.kind.localeCompare(b.kind),
      );
    const stopped = rows.reduce((a, r) => a + r.stopped, 0);
    const met = rows.reduce((a, r) => a + r.met, 0);
    return {
      month: m.key,
      rows,
      breaches,
      totals: {
        stopped,
        met,
        breached: stopped - met,
        compliance: pct(met, stopped),
        openBreached: rows.reduce((a, r) => a + r.openBreached, 0),
      },
    };
  }
}

/** The SLA report as a bilingual workbook (one sheet per section). */
export async function slaReportWorkbook(
  ctx: RequestContext,
  month: string,
  locale: "ar" | "en",
): Promise<Uint8Array> {
  const report = await slaReport(ctx, month, 5000);
  const ar = locale === "ar";
  const name = (t: LocalizedText) => (ar ? t.ar : t.en) || t.en || t.ar;
  return buildWorkbook(
    [
      {
        name: ar ? "الملخص" : "Summary",
        rtl: ar,
        columns: [
          { key: "policy", header: ar ? "السياسة" : "Policy", width: 34 },
          { key: "code", header: ar ? "الرمز" : "Code", width: 16 },
          { key: "recordType", header: ar ? "النوع" : "Record type", width: 14 },
          { key: "kind", header: ar ? "المؤقت" : "Clock", width: 12 },
          { key: "target", header: ar ? "الهدف (دقائق)" : "Target (min)", width: 14 },
          { key: "stopped", header: ar ? "المكتملة" : "Stopped", width: 10 },
          { key: "met", header: ar ? "ضمن المهلة" : "Met", width: 10 },
          { key: "breached", header: ar ? "متجاوزة" : "Breached", width: 10 },
          { key: "compliance", header: ar ? "الالتزام ٪" : "Compliance %", width: 14 },
          { key: "avg", header: ar ? "المتوسط (دقائق)" : "Average (min)", width: 16 },
          { key: "openBreached", header: ar ? "مفتوحة ومتجاوزة" : "Open and breached", width: 18 },
        ],
        rows: report.rows.map((r) => ({
          policy: name(r.policyName),
          code: r.policyCode,
          recordType: r.recordType,
          kind: r.kind,
          target: r.targetMinutes,
          stopped: r.stopped,
          met: r.met,
          breached: r.breached,
          compliance: r.compliance,
          avg: r.avgMinutes,
          openBreached: r.openBreached,
        })),
      },
      {
        name: ar ? "التجاوزات" : "Breaches",
        rtl: ar,
        columns: [
          { key: "ref", header: ar ? "المرجع" : "Ref", width: 12 },
          { key: "title", header: ar ? "العنوان" : "Title", width: 48 },
          { key: "priority", header: ar ? "الأولوية" : "Priority", width: 10 },
          { key: "kind", header: ar ? "المؤقت" : "Clock", width: 12 },
          { key: "policy", header: ar ? "السياسة" : "Policy", width: 16 },
          { key: "breachedAt", header: ar ? "وقت التجاوز" : "Breached at", width: 22 },
          { key: "stoppedAt", header: ar ? "وقت الإيقاف" : "Stopped at", width: 22 },
        ],
        rows: report.breaches.map((b) => ({
          ref: b.ref,
          title: b.title,
          priority: b.priority,
          kind: b.kind,
          policy: b.policyCode,
          breachedAt: b.breachedAt,
          stoppedAt: b.stoppedAt,
        })),
      },
    ],
    { title: `SLA report ${report.month}`, created: new Date() },
  );
}
