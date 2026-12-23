import type { Tx } from "@murshid/db";
import { localDate, taskRef, type LocalizedText } from "@murshid/shared";
import { aggregate, liveControls, toControlLevels, type AggregateResult } from "../assessment";
import { membershipNames, type RequestContext } from "../context";
import { NotFoundError } from "../errors";
import { inspectionRef, RATING_LABELS } from "../inspection";
import { kpiViewsIn, monthRef, slaReportIn, type KpiStatus, type SlaReport } from "../itsm";
import { frameworkPlan, type FrameworkPlan } from "./dashboard";
import { formatNumber, type ReportLang, type ReportModel } from "./model";

/**
 * The SAMA-ready compliance report (PLAN 5.2): the framework's maturity, control by control,
 * with the evidence behind it, the remediation still open, ITSM performance against the
 * framework's KPIs, and the plan. It reports Demo Bank's own records; it quotes no regulatory
 * text, and every control title says whether it is official, a working title or still pending.
 */

type TextStatus = "official" | "working" | "pending";

export interface SamaControlRow {
  code: string;
  domainCode: string;
  title: LocalizedText;
  titleStatus: TextStatus;
  level: number | null;
  assessedLevel: number | null;
  evidenceBackedLevel: number | null;
  target: number;
  gap: number | null;
  owner: string | null;
  department: LocalizedText | null;
  evidenceApproved: number;
  evidenceAwaiting: number;
  openTasks: number;
  overdueTasks: number;
}

export interface SamaReportData {
  asOf: string;
  generatedAt: string;
  preparedBy: string;
  tenant: LocalizedText;
  framework: { id: string; code: string; version: string; name: LocalizedText };
  overall: AggregateResult;
  plan: FrameworkPlan | null;
  domains: Array<{ code: string; title: LocalizedText; titleStatus: TextStatus; aggregate: AggregateResult }>;
  controls: SamaControlRow[];
  overdue: Array<{ ref: string; title: LocalizedText; controlCode: string | null; owner: string | null; dueDate: string; daysLate: number }>;
  evidence: { approved: number; awaiting: number; expiringSoon: number };
  inspection: { ref: string; readiness: number | null; rating: string | null; scoredAt: string | null } | null;
  sla: SlaReport["totals"] | null;
  kpis: Array<{ code: string; name: LocalizedText; unit: string; target: number | null; value: number | null; status: KpiStatus; controls: string[] }>;
}

const OPEN = ["backlog", "todo", "in_progress", "blocked", "in_review"] as const;
const DAY = 86_400_000;

export async function samaReportData(tx: Tx, ctx: RequestContext, frameworkId: string, now: Date): Promise<SamaReportData> {
  const tz = ctx.settings.timeZone;
  const today = localDate(now, tz);
  const todayDate = new Date(`${today}T00:00:00Z`);
  const framework = await tx.framework.findUnique({
    where: { id: frameworkId },
    select: {
      id: true,
      code: true,
      version: true,
      name: true,
      domains: { orderBy: { sortOrder: "asc" }, select: { id: true, code: true, title: true, titleStatus: true } },
      controls: { select: { id: true, title: true, titleStatus: true } },
    },
  });
  if (!framework) throw new NotFoundError("Framework");
  const live = await liveControls(tx, ctx.settings, frameworkId);
  const method = ctx.settings.maturity.aggregation;
  const overall = aggregate(toControlLevels(live, ctx.settings), method);
  const controlIds = live.map((c) => c.controlId);
  const [tenant, links, tasks, expiringSoon, inspection, plan] = await Promise.all([
    tx.tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true } }),
    tx.evidenceControl.findMany({ where: { controlId: { in: controlIds } }, select: { controlId: true, evidence: { select: { id: true, status: true } } } }),
    tx.task.findMany({
      where: { frameworkId, status: { in: [...OPEN] } },
      select: { number: true, title: true, controlId: true, ownerId: true, dueDate: true },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
    }),
    tx.evidence.count({
      where: {
        status: "approved",
        validUntil: { gte: todayDate, lte: new Date(todayDate.getTime() + ctx.settings.tasks.evidenceExpiryWarningDays * DAY) },
        controls: { some: { controlId: { in: controlIds } } },
      },
    }),
    tx.inspection.findFirst({ where: { frameworkId, status: "scored" }, orderBy: { scoredAt: "desc" }, select: { number: true, readiness: true, rating: true, scoredAt: true } }),
    frameworkPlan(tx, ctx, frameworkId, live, today, overall),
  ]);
  const departmentIds = [...new Set(live.map((c) => c.departmentId).filter((d): d is string => !!d))];
  const departments = new Map(
    (departmentIds.length ? await tx.department.findMany({ where: { id: { in: departmentIds } }, select: { id: true, name: true } }) : []).map((d) => [d.id, d.name as LocalizedText]),
  );
  const names = await membershipNames(tx, [...live.map((c) => c.ownerId), ...tasks.map((t) => t.ownerId), ctx.membershipId]);
  const titles = new Map(framework.controls.map((c) => [c.id, c]));
  const codes = new Map(live.map((c) => [c.controlId, c.code]));
  const domainCodes = new Map(framework.domains.map((d) => [d.id, d.code]));

  const evidenceBy = new Map<string, { approved: Set<string>; awaiting: Set<string> }>();
  for (const l of links) {
    const e = evidenceBy.get(l.controlId) ?? { approved: new Set(), awaiting: new Set() };
    if (l.evidence.status === "approved") e.approved.add(l.evidence.id);
    if (l.evidence.status === "submitted") e.awaiting.add(l.evidence.id);
    evidenceBy.set(l.controlId, e);
  }
  const isOverdue = (t: { dueDate: Date | null }) => t.dueDate != null && t.dueDate < todayDate;
  const controls: SamaControlRow[] = live.map((c) => {
    const meta = titles.get(c.controlId);
    const mine = tasks.filter((t) => t.controlId === c.controlId);
    return {
      code: c.code,
      domainCode: domainCodes.get(c.domainId) ?? "",
      title: (meta?.title ?? { ar: "", en: "" }) as LocalizedText,
      titleStatus: (meta?.titleStatus ?? "pending") as TextStatus,
      level: c.level,
      assessedLevel: c.assessedLevel,
      evidenceBackedLevel: c.evidenceBackedLevel,
      target: c.target,
      gap: c.level == null ? null : Math.max(0, c.target - c.level),
      owner: c.ownerId ? (names.get(c.ownerId) ?? null) : null,
      department: c.departmentId ? (departments.get(c.departmentId) ?? null) : null,
      evidenceApproved: evidenceBy.get(c.controlId)?.approved.size ?? 0,
      evidenceAwaiting: evidenceBy.get(c.controlId)?.awaiting.size ?? 0,
      openTasks: mine.length,
      overdueTasks: mine.filter(isOverdue).length,
    };
  });
  const allEvidence = { approved: new Set<string>(), awaiting: new Set<string>() };
  for (const e of evidenceBy.values()) {
    e.approved.forEach((id) => allEvidence.approved.add(id));
    e.awaiting.forEach((id) => allEvidence.awaiting.add(id));
  }

  const month = monthRef(today.slice(0, 7), tz);
  const [sla, kpiViews] = await Promise.all([slaReportIn(tx, month, 0), kpiViewsIn(tx, month.key, 1)]);
  const kpis = kpiViews
    .filter((k) => k.controls.some((c) => c.frameworkCode === framework.code))
    .map((k) => ({
      code: k.code,
      name: k.name,
      unit: k.unit,
      target: k.target,
      value: k.current.value,
      status: k.current.status,
      controls: k.controls.filter((c) => c.frameworkCode === framework.code).map((c) => c.code),
    }));

  return {
    asOf: today,
    generatedAt: now.toISOString(),
    preparedBy: ctx.membershipId ? (names.get(ctx.membershipId) ?? "") : "",
    tenant: (tenant?.name ?? { ar: "", en: "" }) as LocalizedText,
    framework: { id: framework.id, code: framework.code, version: framework.version, name: framework.name as LocalizedText },
    overall,
    plan,
    domains: framework.domains.map((d) => ({
      code: d.code,
      title: d.title as LocalizedText,
      titleStatus: d.titleStatus as TextStatus,
      aggregate: aggregate(toControlLevels(live.filter((c) => c.domainId === d.id), ctx.settings), method),
    })),
    controls,
    overdue: tasks.filter(isOverdue).map((t) => ({
      ref: taskRef(t.number),
      title: t.title as LocalizedText,
      controlCode: t.controlId ? (codes.get(t.controlId) ?? null) : null,
      owner: t.ownerId ? (names.get(t.ownerId) ?? null) : null,
      dueDate: t.dueDate!.toISOString().slice(0, 10),
      daysLate: Math.round((todayDate.getTime() - t.dueDate!.getTime()) / DAY),
    })),
    evidence: { approved: allEvidence.approved.size, awaiting: allEvidence.awaiting.size, expiringSoon },
    inspection: inspection
      ? { ref: inspectionRef(inspection.number), readiness: inspection.readiness, rating: inspection.rating, scoredAt: inspection.scoredAt ? localDate(inspection.scoredAt, tz) : null }
      : null,
    sla: sla.totals,
    kpis,
  };
}

// ---------------------------------------------------------------------------------------------
// The model, per language

const T = {
  title: { ar: "تقرير الامتثال والجاهزية", en: "Compliance and readiness report" },
  organisation: { ar: "الجهة", en: "Organisation" },
  framework: { ar: "الإطار", en: "Framework" },
  asOf: { ar: "كما في", en: "As of" },
  preparedBy: { ar: "أعدّه", en: "Prepared by" },
  generated: { ar: "تاريخ الإنشاء", en: "Generated" },
  summary: { ar: "الملخص التنفيذي", en: "Executive summary" },
  level: { ar: "مستوى النضج الحالي", en: "Current maturity" },
  target: { ar: "المستوى المستهدف", en: "Target" },
  atTarget: { ar: "الضوابط عند المستهدف", en: "Controls at target" },
  assessed: { ar: "الضوابط المقيَّمة", en: "Controls assessed" },
  planned: { ar: "المخطط له اليوم", en: "Planned for today" },
  planStatus: { ar: "حالة الخطة", en: "Plan status" },
  deadline: { ar: "الموعد النهائي للهدف", en: "Goal deadline" },
  inspection: { ar: "آخر تفتيش تجريبي", en: "Latest mock inspection" },
  domains: { ar: "النضج حسب المجال", en: "Maturity by domain" },
  controls: { ar: "تفاصيل الضوابط", en: "Control detail" },
  overdue: { ar: "أعمال المعالجة المتأخرة", en: "Overdue remediation" },
  evidence: { ar: "الأدلة", en: "Evidence" },
  itsm: { ar: "أداء إدارة الخدمات", en: "Service management performance" },
  notTitled: { ar: "(العنوان الرسمي لم يُعتمد بعد)", en: "(official title not yet confirmed)" },
} as const;

const PLAN_STATUS = {
  ahead: { ar: "متقدم على الخطة", en: "Ahead of plan" },
  on_track: { ar: "وفق الخطة", en: "On track" },
  behind: { ar: "متأخر عن الخطة", en: "Behind plan" },
  unknown: { ar: "غير متاح", en: "Not available" },
} as const;

const TEXT_STATUS: Record<TextStatus, LocalizedText> = {
  official: { ar: "رسمي", en: "Official" },
  working: { ar: "صياغة عمل", en: "Working" },
  pending: { ar: "بانتظار النص الرسمي", en: "Pending" },
};

const KPI_STATUS: Record<KpiStatus, LocalizedText> = {
  met: { ar: "محقق", en: "Met" },
  warning: { ar: "تحذير", en: "Warning" },
  missed: { ar: "غير محقق", en: "Missed" },
  no_target: { ar: "بلا مستهدف", en: "No target" },
  no_data: { ar: "لا بيانات", en: "No data" },
};

/** Text in the report's language, falling back to the other one. */
export function pick(text: LocalizedText | null | undefined, lang: ReportLang): string {
  if (!text) return "";
  return (lang === "ar" ? text.ar || text.en : text.en || text.ar) ?? "";
}

function pct(value: number | null, lang: ReportLang): string {
  return value == null ? "—" : `${formatNumber(Math.round(value * 1000) / 10, lang)}%`;
}

export function samaReportModel(d: SamaReportData, lang: ReportLang): ReportModel {
  const l = lang;
  const n = (v: number | null) => formatNumber(v, l);
  const title = (t: LocalizedText) => pick(t, l) || T.notTitled[l];
  const summary: Array<[string, string]> = [
    [T.level[l], n(d.overall.level)],
    [T.target[l], n(d.overall.target)],
    [T.atTarget[l], pct(d.overall.atTarget, l)],
    [T.assessed[l], `${d.overall.assessed} / ${d.overall.total}`],
  ];
  if (d.plan) {
    summary.push([T.planned[l], n(d.plan.plannedToday)], [T.planStatus[l], PLAN_STATUS[d.plan.status][l]], [T.deadline[l], d.plan.deadline]);
  }
  if (d.inspection) {
    summary.push([T.inspection[l], `${d.inspection.ref} · ${pct(d.inspection.readiness, l)} · ${pick(RATING_LABELS[d.inspection.rating as keyof typeof RATING_LABELS], l) || "—"}`]);
  }
  const ar = l === "ar";
  return {
    lang: l,
    title: T.title[l],
    subtitle: `${pick(d.framework.name, l)} (${d.framework.code} ${d.framework.version})`,
    meta: [
      [T.organisation[l], pick(d.tenant, l)],
      [T.framework[l], `${d.framework.code} ${d.framework.version}`],
      [T.asOf[l], d.asOf],
      [T.preparedBy[l], d.preparedBy],
      [T.generated[l], d.generatedAt.slice(0, 16).replace("T", " ") + " UTC"],
    ],
    sections: [
      { key: "summary", heading: T.summary[l], facts: summary },
      {
        key: "domains",
        heading: T.domains[l],
        bars: d.domains.map((x) => ({ label: `${x.code} ${pick(x.title, l)}`.trim(), value: x.aggregate.level, target: x.aggregate.target })),
        table: {
          sheet: ar ? "المجالات" : "Domains",
          columns: [
            { key: "code", header: ar ? "الرمز" : "Code", width: 10, ltr: true },
            { key: "title", header: ar ? "المجال" : "Domain", width: 44 },
            { key: "titleStatus", header: ar ? "حالة العنوان" : "Title status", width: 18 },
            { key: "level", header: ar ? "المستوى" : "Level", width: 10, numeric: true },
            { key: "target", header: ar ? "المستهدف" : "Target", width: 10, numeric: true },
            { key: "atTarget", header: ar ? "عند المستهدف" : "At target", width: 14, numeric: true },
            { key: "assessed", header: ar ? "المقيَّمة" : "Assessed", width: 12, numeric: true },
          ],
          rows: d.domains.map((x) => ({
            code: x.code,
            title: title(x.title),
            titleStatus: TEXT_STATUS[x.titleStatus][l],
            level: x.aggregate.level,
            target: x.aggregate.target,
            atTarget: pct(x.aggregate.atTarget, l),
            assessed: `${x.aggregate.assessed} / ${x.aggregate.total}`,
          })),
        },
      },
      {
        key: "controls",
        heading: T.controls[l],
        table: {
          sheet: ar ? "الضوابط" : "Controls",
          columns: [
            { key: "code", header: ar ? "الرمز" : "Code", width: 10, ltr: true },
            { key: "title", header: ar ? "الضابط" : "Control", width: 40 },
            { key: "titleStatus", header: ar ? "حالة العنوان" : "Title status", width: 16 },
            { key: "level", header: ar ? "المستوى" : "Level", width: 9, numeric: true },
            { key: "target", header: ar ? "المستهدف" : "Target", width: 9, numeric: true },
            { key: "gap", header: ar ? "الفجوة" : "Gap", width: 8, numeric: true },
            { key: "assessed", header: ar ? "المقيَّم" : "Assessed", width: 9, numeric: true },
            { key: "evidenceBacked", header: ar ? "المدعوم بالأدلة" : "Evidence-backed", width: 14, numeric: true },
            { key: "evidence", header: ar ? "أدلة معتمدة" : "Approved evidence", width: 12, numeric: true },
            { key: "awaiting", header: ar ? "بانتظار المراجعة" : "Awaiting review", width: 12, numeric: true },
            { key: "open", header: ar ? "مهام مفتوحة" : "Open tasks", width: 11, numeric: true },
            { key: "overdue", header: ar ? "متأخرة" : "Overdue", width: 9, numeric: true },
            { key: "owner", header: ar ? "المالك" : "Owner", width: 22 },
            { key: "department", header: ar ? "الإدارة" : "Department", width: 26 },
          ],
          rows: d.controls.map((c) => ({
            code: c.code,
            title: title(c.title),
            titleStatus: TEXT_STATUS[c.titleStatus][l],
            level: c.level,
            target: c.target,
            gap: c.gap,
            assessed: c.assessedLevel,
            evidenceBacked: c.evidenceBackedLevel,
            evidence: c.evidenceApproved,
            awaiting: c.evidenceAwaiting,
            open: c.openTasks,
            overdue: c.overdueTasks,
            owner: c.owner ?? "—",
            department: pick(c.department, l) || "—",
          })),
        },
      },
      {
        key: "overdue",
        heading: `${T.overdue[l]} (${d.overdue.length})`,
        table: {
          sheet: ar ? "المتأخرة" : "Overdue",
          pdfLimit: 40,
          columns: [
            { key: "ref", header: ar ? "المرجع" : "Ref", width: 10, ltr: true },
            { key: "title", header: ar ? "المهمة" : "Task", width: 50 },
            { key: "control", header: ar ? "الضابط" : "Control", width: 10, ltr: true },
            { key: "owner", header: ar ? "المالك" : "Owner", width: 22 },
            { key: "due", header: ar ? "الاستحقاق" : "Due", width: 12, ltr: true },
            { key: "late", header: ar ? "أيام التأخير" : "Days late", width: 10, numeric: true },
          ],
          rows: d.overdue.map((t) => ({ ref: t.ref, title: pick(t.title, l), control: t.controlCode ?? "—", owner: t.owner ?? "—", due: t.dueDate, late: t.daysLate })),
        },
      },
      {
        key: "evidence",
        heading: T.evidence[l],
        facts: [
          [ar ? "أدلة معتمدة" : "Approved", n(d.evidence.approved)],
          [ar ? "بانتظار المراجعة" : "Awaiting review", n(d.evidence.awaiting)],
          [ar ? "تنتهي صلاحيتها قريبًا" : "Expiring soon", n(d.evidence.expiringSoon)],
        ],
      },
      {
        key: "itsm",
        heading: T.itsm[l],
        facts: d.sla
          ? [
              [ar ? "التزام اتفاقيات مستوى الخدمة هذا الشهر" : "SLA compliance this month", d.sla.compliance == null ? "—" : `${n(d.sla.compliance)}%`],
              [ar ? "المؤقتات المنتهية / المحققة" : "Clocks stopped / met", `${d.sla.stopped} / ${d.sla.met}`],
              [ar ? "تجاوزات ما زالت مفتوحة" : "Breaches still open", n(d.sla.openBreached)],
            ]
          : [],
        table: {
          sheet: ar ? "المؤشرات" : "KPIs",
          columns: [
            { key: "code", header: ar ? "الرمز" : "Code", width: 18, ltr: true },
            { key: "name", header: ar ? "المؤشر" : "KPI", width: 40 },
            { key: "target", header: ar ? "المستهدف" : "Target", width: 10, numeric: true },
            { key: "value", header: ar ? "القيمة" : "Value", width: 10, numeric: true },
            { key: "status", header: ar ? "الحالة" : "Status", width: 14 },
            { key: "controls", header: ar ? "الضوابط" : "Controls", width: 18, ltr: true },
          ],
          rows: d.kpis.map((k) => ({ code: k.code, name: pick(k.name, l), target: k.target, value: k.value, status: KPI_STATUS[k.status][l], controls: k.controls.join(", ") })),
        },
      },
    ],
    notes: ar
      ? [
          "يعرض هذا التقرير سجلات الجهة في كيوبترا كما هي في تاريخ الإنشاء، ولا يقتبس أي نص تنظيمي.",
          "عناوين الضوابط الموسومة «بانتظار النص الرسمي» أو «صياغة عمل» ليست نصًا رسميًا صادرًا عن البنك المركزي السعودي.",
          "المستوى الحالي هو المستوى المقيَّم أو المدعوم بالأدلة وفق إعدادات الجهة؛ الفجوة = المستهدف − المستوى.",
        ]
      : [
          "This report shows the organisation's records in QUPETra as of the generation date. It quotes no regulatory text.",
          "Control titles marked Pending or Working are not official text issued by SAMA.",
          "Current level is the assessed or evidence-backed level, per the organisation's settings; gap = target − level.",
        ],
    footer: `${pick(d.tenant, l)} · ${T.title[l]} · ${d.framework.code} · ${d.asOf} · ${ar ? "أُنشئ في كيوبترا" : "Generated by QUPETra"}`,
  };
}
