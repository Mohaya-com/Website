import { buildWorkbook } from "@murshid/integrations";
import { itsmRef, type ItsmRecordType, type LocalizedText } from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";
import { Prisma, type Tx } from "@murshid/db";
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

/**
 * For reports that already hold a transaction and check their own permission. The counting is done
 * in SQL: a large bank's month is thousands of clocks, and the board dashboard and the SAMA report
 * need only the totals (maxBreaches 0). A clock belongs to the month when it stopped in it, or when
 * it had breached by the month's end and was still running then.
 */
export async function slaReportIn(tx: Tx, m: MonthRef, maxBreaches = 500): Promise<SlaReport> {
  const { start, end } = m.period;
  const inMonth = Prisma.sql`
    FROM app.sla_timer t
    LEFT JOIN app.incident i ON t.record_type = 'incident' AND i.id = t.record_id
    LEFT JOIN app.service_request r ON t.record_type = 'request' AND r.id = t.record_id
    JOIN app.sla_policy p ON p.id = t.policy_id
   WHERE ((t.stopped_at >= ${start} AND t.stopped_at < ${end})
       OR (t.stopped_at IS NULL AND t.breached AND t.breached_at < ${end})
       OR (t.stopped_at >= ${end} AND t.breached AND t.breached_at < ${end}))
     AND coalesce(i.status::text, r.status::text, '') NOT IN ('cancelled', 'rejected')`;
  const stoppedIn = Prisma.sql`coalesce(t.stopped_at >= ${start} AND t.stopped_at < ${end}, false)`;
  const [groups, breachRows] = await Promise.all([
    tx.$queryRaw<
      Array<{
        policy_id: string;
        code: string;
        name: LocalizedText;
        position: number;
        kind: "response" | "resolution";
        record_type: ItsmRecordType;
        target_minutes: number;
        stopped: number;
        breached: number;
        open_breached: number;
        avg_minutes: number | null;
      }>
    >`
      SELECT t.policy_id, p.code, p.name, p.position, t.kind::text AS kind,
             (array_agg(t.record_type::text ORDER BY t.breached_at NULLS LAST, t.id))[1] AS record_type,
             (array_agg(t.target_minutes ORDER BY t.breached_at NULLS LAST, t.id))[1] AS target_minutes,
             count(*) FILTER (WHERE ${stoppedIn})::int AS stopped,
             count(*) FILTER (WHERE ${stoppedIn} AND t.breached)::int AS breached,
             count(*) FILTER (WHERE NOT ${stoppedIn})::int AS open_breached,
             round(avg(t.elapsed_minutes) FILTER (WHERE ${stoppedIn}))::int AS avg_minutes
      ${inMonth}
      GROUP BY t.policy_id, p.code, p.name, p.position, t.kind`,
    maxBreaches > 0
      ? tx.$queryRaw<
          Array<{
            record_type: ItsmRecordType;
            record_id: string;
            kind: "response" | "resolution";
            code: string;
            breached_at: Date | null;
            stopped_at: Date | null;
            stopped_in: boolean;
            number: number | null;
            title: string | null;
            item_name: LocalizedText | null;
            priority: number | null;
          }>
        >`
          SELECT t.record_type::text AS record_type, t.record_id, t.kind::text AS kind, p.code, t.breached_at, t.stopped_at,
                 ${stoppedIn} AS stopped_in, coalesce(i.number, r.number) AS number, i.title, i.priority,
                 (SELECT ci.name FROM app.catalog_item ci WHERE ci.id = r.item_id) AS item_name
          ${inMonth} AND t.breached
          ORDER BY t.breached_at NULLS LAST, t.id
          LIMIT ${maxBreaches}`
      : Promise.resolve([]),
  ]);

  const rows: SlaReportRow[] = groups
    .map((g) => ({
      policyId: g.policy_id,
      policyCode: g.code,
      policyName: g.name,
      recordType: g.record_type,
      kind: g.kind,
      stopped: g.stopped,
      met: g.stopped - g.breached,
      breached: g.breached,
      compliance: pct(g.stopped - g.breached, g.stopped),
      avgMinutes: g.avg_minutes,
      targetMinutes: g.target_minutes,
      openBreached: g.open_breached,
      position: g.position,
    }))
    .sort((a, b) => a.position - b.position || a.policyCode.localeCompare(b.policyCode) || a.kind.localeCompare(b.kind))
    .map(({ position: _position, ...row }) => row);
  const breaches: SlaBreachRow[] = breachRows.map((b) => {
    const refKind = REF_KIND[b.record_type];
    return {
      ref: b.number != null && refKind ? itsmRef(refKind, b.number) : b.record_id.slice(0, 8),
      recordType: b.record_type,
      recordId: b.record_id,
      title: b.title ?? b.item_name?.en ?? "",
      priority: b.priority,
      kind: b.kind,
      policyCode: b.code,
      breachedAt: b.breached_at?.toISOString() ?? null,
      stoppedAt: b.stopped_in ? (b.stopped_at?.toISOString() ?? null) : null,
    };
  });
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
