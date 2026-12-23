import type { Tx } from "@murshid/db";
import { localDate, taskRef, type LocalizedText } from "@murshid/shared";
import { membershipNames, type RequestContext } from "../context";
import { inspectionRef, RATING_LABELS } from "../inspection";
import { REGULATORY_STATUS_LABELS, regulatoryRef } from "../regulatory";
import { boardDashboardIn, type BoardDashboard } from "./dashboard";
import { formatNumber, type ReportLang, type ReportModel } from "./model";
import { pick } from "./sama-report";

/**
 * The board report (PLAN 5.2): the dashboard on paper for the board or its IT committee:
 * maturity against plan for each framework, delivery, the most overdue work, ITSM performance,
 * mock inspections and regulatory changes in progress.
 */

export interface BoardReportData {
  generatedAt: string;
  preparedBy: string;
  tenant: LocalizedText;
  dashboard: BoardDashboard;
  topOverdue: Array<{ ref: string; title: LocalizedText; owner: string | null; dueDate: string; daysLate: number }>;
  inspections: Array<{ ref: string; frameworkCode: string; readiness: number | null; rating: string | null; scoredAt: string | null }>;
  regulatory: Array<{ ref: string; title: LocalizedText; issuer: string; status: string; effectiveOn: string | null }>;
}

const OPEN = ["backlog", "todo", "in_progress", "blocked", "in_review"] as const;
const DAY = 86_400_000;

export async function boardReportData(tx: Tx, ctx: RequestContext, now: Date): Promise<BoardReportData> {
  const tz = ctx.settings.timeZone;
  const dashboard = await boardDashboardIn(tx, ctx, now);
  const todayDate = new Date(`${dashboard.asOf}T00:00:00Z`);
  const [tenant, overdue, inspections, regulatory] = await Promise.all([
    tx.tenant.findUnique({ where: { id: ctx.tenantId }, select: { name: true } }),
    tx.task.findMany({
      where: { status: { in: [...OPEN] }, dueDate: { lt: todayDate } },
      orderBy: [{ dueDate: "asc" }, { number: "asc" }],
      take: 10,
      select: { number: true, title: true, ownerId: true, dueDate: true },
    }),
    tx.inspection.findMany({
      where: { status: "scored" },
      orderBy: { scoredAt: "desc" },
      take: 5,
      select: { number: true, readiness: true, rating: true, scoredAt: true, frameworkId: true },
    }),
    tx.regulatoryUpdate.findMany({
      where: { status: { not: "rejected" } },
      orderBy: [{ issuedOn: "desc" }, { number: "desc" }],
      take: 10,
      select: { number: true, title: true, issuer: true, status: true, effectiveOn: true },
    }),
  ]);
  const frameworkCodes = new Map(
    (await tx.framework.findMany({ where: { id: { in: [...new Set(inspections.map((i) => i.frameworkId))] } }, select: { id: true, code: true } })).map((f) => [f.id, f.code]),
  );
  const names = await membershipNames(tx, [...overdue.map((t) => t.ownerId), ctx.membershipId]);
  return {
    generatedAt: now.toISOString(),
    preparedBy: ctx.membershipId ? (names.get(ctx.membershipId) ?? "") : "",
    tenant: (tenant?.name ?? { ar: "", en: "" }) as LocalizedText,
    dashboard,
    topOverdue: overdue.map((t) => ({
      ref: taskRef(t.number),
      title: t.title as LocalizedText,
      owner: t.ownerId ? (names.get(t.ownerId) ?? null) : null,
      dueDate: t.dueDate!.toISOString().slice(0, 10),
      daysLate: Math.round((todayDate.getTime() - t.dueDate!.getTime()) / DAY),
    })),
    inspections: inspections.map((i) => ({
      ref: inspectionRef(i.number),
      frameworkCode: frameworkCodes.get(i.frameworkId) ?? "",
      readiness: i.readiness,
      rating: i.rating,
      scoredAt: i.scoredAt ? localDate(i.scoredAt, tz) : null,
    })),
    regulatory: regulatory.map((r) => ({
      ref: regulatoryRef(r.number),
      title: r.title as LocalizedText,
      issuer: r.issuer,
      status: r.status,
      effectiveOn: r.effectiveOn ? r.effectiveOn.toISOString().slice(0, 10) : null,
    })),
  };
}

const PLAN_STATUS = {
  ahead: { ar: "متقدم على الخطة", en: "Ahead of plan" },
  on_track: { ar: "وفق الخطة", en: "On track" },
  behind: { ar: "متأخر عن الخطة", en: "Behind plan" },
  unknown: { ar: "لا توجد خطة معتمدة", en: "No approved plan" },
} as const;

export function boardReportModel(d: BoardReportData, lang: ReportLang): ReportModel {
  const l = lang;
  const ar = l === "ar";
  const n = (v: number | null) => formatNumber(v, l);
  const pct = (v: number | null) => (v == null ? "—" : `${formatNumber(Math.round(v * 1000) / 10, l)}%`);
  const db = d.dashboard;
  const title = ar ? "تقرير مجلس الإدارة: حوكمة تقنية المعلومات والامتثال" : "Board report: IT governance and compliance";
  return {
    lang: l,
    title,
    subtitle: pick(d.tenant, l),
    meta: [
      [ar ? "كما في" : "As of", db.asOf],
      [ar ? "أعدّه" : "Prepared by", d.preparedBy],
      [ar ? "تاريخ الإنشاء" : "Generated", `${d.generatedAt.slice(0, 16).replace("T", " ")} UTC`],
    ],
    sections: [
      ...db.frameworks.map((f) => ({
        key: `framework-${f.code}`,
        heading: `${ar ? "النضج" : "Maturity"}: ${pick(f.name, l)} (${f.code})`,
        facts: [
          [ar ? "المستوى الحالي / المستهدف" : "Current / target", `${n(f.overall.level)} / ${n(f.overall.target)}`],
          [ar ? "الضوابط عند المستهدف" : "Controls at target", pct(f.overall.atTarget)],
          [ar ? "المخطط له اليوم" : "Planned for today", n(f.plan?.plannedToday ?? null)],
          [ar ? "حالة الخطة" : "Plan status", PLAN_STATUS[f.plan?.status ?? "unknown"][l]],
          [ar ? "الموعد النهائي" : "Deadline", f.plan?.deadline ?? "—"],
        ] as Array<[string, string]>,
        bars: f.domains.map((x) => ({ label: `${x.code} ${pick(x.title, l)}`.trim(), value: x.aggregate.level, target: x.aggregate.target })),
      })),
      {
        key: "delivery",
        heading: ar ? "تنفيذ خطة المعالجة" : "Remediation delivery",
        facts: [
          [ar ? "المهام المفتوحة" : "Open tasks", n(db.tasks.open)],
          [ar ? "المتأخرة" : "Overdue", n(db.tasks.overdue)],
          [ar ? "المستحقة حتى اليوم / المنجزة منها" : "Due to date / done", `${db.tasks.dueToDate} / ${db.tasks.doneOfDue}`],
          [ar ? "المنجزة في آخر 30 يومًا" : "Done in the last 30 days", n(db.tasks.trend.done.reduce((a, p) => a + p.value, 0))],
        ],
        table: {
          sheet: ar ? "الأكثر تأخرًا" : "Most overdue",
          columns: [
            { key: "ref", header: ar ? "المرجع" : "Ref", width: 10, ltr: true },
            { key: "title", header: ar ? "المهمة" : "Task", width: 50 },
            { key: "owner", header: ar ? "المالك" : "Owner", width: 22 },
            { key: "due", header: ar ? "الاستحقاق" : "Due", width: 12, ltr: true },
            { key: "late", header: ar ? "أيام التأخير" : "Days late", width: 10, numeric: true },
          ],
          rows: d.topOverdue.map((t) => ({ ref: t.ref, title: pick(t.title, l), owner: t.owner ?? "—", due: t.dueDate, late: t.daysLate })),
        },
      },
      {
        key: "departments",
        heading: ar ? "النضج حسب الإدارة" : "Maturity by department",
        table: {
          sheet: ar ? "الإدارات" : "Departments",
          columns: [
            { key: "name", header: ar ? "الإدارة" : "Department", width: 36 },
            { key: "level", header: ar ? "المستوى" : "Level", width: 10, numeric: true },
            { key: "target", header: ar ? "المستهدف" : "Target", width: 10, numeric: true },
            { key: "controls", header: ar ? "الضوابط" : "Controls", width: 10, numeric: true },
            { key: "open", header: ar ? "مهام مفتوحة" : "Open tasks", width: 12, numeric: true },
            { key: "overdue", header: ar ? "متأخرة" : "Overdue", width: 10, numeric: true },
          ],
          rows: db.departments.map((x) => ({
            name: typeof x.name === "string" ? x.name : pick(x.name, l),
            level: x.aggregate.level,
            target: x.aggregate.target,
            controls: x.aggregate.total,
            open: x.openTasks,
            overdue: x.overdueTasks,
          })),
        },
      },
      {
        key: "itsm",
        heading: ar ? "أداء إدارة الخدمات" : "Service management",
        facts: [
          [ar ? "الحوادث المفتوحة" : "Open incidents", n(db.itsm.incidentsOpen)],
          [ar ? "تجاوزات اتفاقيات الخدمة المفتوحة" : "Open SLA breaches", n(db.itsm.slaBreachedOpen)],
          [ar ? "التزام اتفاقيات الخدمة هذا الشهر" : "SLA compliance this month", db.itsm.sla?.compliance == null ? "—" : `${n(db.itsm.sla.compliance)}%`],
          [ar ? "أدلة بانتظار المراجعة" : "Evidence awaiting review", n(db.itsm.evidenceAwaiting)],
        ],
        table: db.itsm.kpis
          ? {
              sheet: ar ? "المؤشرات" : "KPIs",
              columns: [
                { key: "code", header: ar ? "الرمز" : "Code", width: 18, ltr: true },
                { key: "name", header: ar ? "المؤشر" : "KPI", width: 40 },
                { key: "target", header: ar ? "المستهدف" : "Target", width: 10, numeric: true },
                { key: "value", header: ar ? "القيمة" : "Value", width: 10, numeric: true },
              ],
              rows: db.itsm.kpis.map((k) => ({ code: k.code, name: pick(k.name, l), target: k.target, value: k.value })),
            }
          : undefined,
      },
      {
        key: "inspections",
        heading: ar ? "التفتيش التجريبي" : "Mock inspections",
        table: {
          sheet: ar ? "التفتيش" : "Inspections",
          columns: [
            { key: "ref", header: ar ? "المرجع" : "Ref", width: 10, ltr: true },
            { key: "framework", header: ar ? "الإطار" : "Framework", width: 14, ltr: true },
            { key: "readiness", header: ar ? "الجاهزية" : "Readiness", width: 12, numeric: true },
            { key: "rating", header: ar ? "التقدير" : "Rating", width: 16 },
            { key: "date", header: ar ? "التاريخ" : "Date", width: 12, ltr: true },
          ],
          rows: d.inspections.map((i) => ({
            ref: i.ref,
            framework: i.frameworkCode,
            readiness: pct(i.readiness),
            rating: pick(RATING_LABELS[i.rating as keyof typeof RATING_LABELS], l) || "—",
            date: i.scoredAt ?? "—",
          })),
        },
      },
      {
        key: "regulatory",
        heading: ar ? "المستجدات التنظيمية" : "Regulatory changes",
        table: {
          sheet: ar ? "المستجدات" : "Regulatory",
          columns: [
            { key: "ref", header: ar ? "المرجع" : "Ref", width: 10, ltr: true },
            { key: "title", header: ar ? "العنوان" : "Title", width: 50 },
            { key: "issuer", header: ar ? "الجهة المصدرة" : "Issuer", width: 14 },
            { key: "status", header: ar ? "الحالة" : "Status", width: 14 },
            { key: "effective", header: ar ? "تاريخ السريان" : "Effective", width: 12, ltr: true },
          ],
          rows: d.regulatory.map((r) => ({
            ref: r.ref,
            title: pick(r.title, l),
            issuer: r.issuer,
            status: pick(REGULATORY_STATUS_LABELS[r.status], l),
            effective: r.effectiveOn ?? "—",
          })),
        },
      },
    ],
    notes: ar
      ? [
          "يعرض هذا التقرير سجلات الجهة في كيوبترا كما هي في تاريخ الإنشاء، ولا يقتبس أي نص تنظيمي.",
          "المستجدات التنظيمية المسجلة في كيوبترا ملخصات أعدّتها الجهة، وليست نصوصًا رسمية.",
        ]
      : [
          "This report shows the organisation's records in QuPetra as of the generation date. It quotes no regulatory text.",
          "Regulatory changes registered in QuPetra are the organisation's own summaries, not official text.",
        ],
    footer: `${pick(d.tenant, l)} · ${title} · ${db.asOf} · ${ar ? "أُنشئ في كيوبترا" : "Generated by QuPetra"}`,
  };
}
