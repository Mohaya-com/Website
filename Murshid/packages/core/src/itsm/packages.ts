import { createHash } from "node:crypto";
import { withTenant, type Tx } from "@murshid/db";
import { buildWorkbook, escapeHtml, renderPdf, sha256Hex, type SheetSpec } from "@murshid/integrations";
import { itsmRef, localDate, newId, type ItsmRecordType, type LocalizedText, type TenantSettings } from "@murshid/shared";
import { fileStore } from "../channels";
import { config } from "../config";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError } from "../errors";
import { recomputeEvidenceLevels } from "../evidence";
import { nextNumbers } from "../tasks";
import { resolveControls } from "./bridge";
import { roleHolders, systemContext, tenantSettings } from "./common";
import { kpiStatus, type KpiDirection, type KpiStatus, type KpiUnit } from "./kpi-calc";
import { computeKpis, computeKpisIn, monthRef, previousMonth, type MonthRef } from "./kpi";

/**
 * Monthly evidence packages (PLAN 4.9, docs/ARCHITECTURE.md §14). For each control a bridge rule
 * covers, a package gathers the month's tagged ITSM records and the control's KPIs into an XLSX
 * workbook, an optional PDF and a JSON manifest holding the SHA-256 of every file. Files are
 * stored write-once; a regeneration after late changes is a new version, never an overwrite. The
 * package is submitted as evidence (kind itsm_package) against the control's "compliance
 * monitored" and "KPIs" criteria, and goes through the normal evidence review.
 */

export const PACKAGE_CRITERIA = ["L3-COMPLIANCE-MONITORING", "L3-KPIS"] as const;
export const MANIFEST_SCHEMA = "murshid.itsm-package/1";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface PackageRecordRow {
  ref: string;
  type: ItsmRecordType;
  title: string;
  status: string;
  level: string;
  opened: string | null;
  closed: string | null;
  slaBreached: boolean | null;
}

export interface PackageKpiRow {
  code: string;
  name: LocalizedText;
  unit: KpiUnit;
  target: number | null;
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  status: KpiStatus;
}

export interface PackageManifest {
  schema: typeof MANIFEST_SCHEMA;
  tenant: { id: string; name: LocalizedText };
  control: { id: string; frameworkCode: string; code: string; title: LocalizedText; textStatus: string };
  period: { month: string; firstDate: string; lastDate: string; timeZone: string };
  version: number;
  generatedAt: string;
  generatedBy: string | null;
  rules: string[];
  /** Hash of the records and KPIs alone: unchanged content is not packaged again. */
  contentSha256: string;
  counts: Record<string, number>;
  kpis: PackageKpiRow[];
  records: PackageRecordRow[];
  files: Array<{ name: string; key: string; sha256: string; bytes: number; mimeType: string }>;
  notes: string[];
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Records tagged to a control that were live during the period, by type. */
async function recordRows(tx: Tx, controlId: string, types: readonly ItsmRecordType[], month: MonthRef): Promise<PackageRecordRow[]> {
  const { start, end } = month.period;
  const tags = await tx.itsmControlTag.findMany({ where: { controlId, recordType: { in: [...types] } }, select: { recordType: true, recordId: true } });
  const ids = (t: ItsmRecordType) => tags.filter((x) => x.recordType === t).map((x) => x.recordId);
  const breachedOf = async (type: ItsmRecordType, recordIds: string[]) => {
    if (!recordIds.length) return new Set<string>();
    const rows = await tx.slaTimer.findMany({ where: { recordType: type, recordId: { in: recordIds }, breached: true }, select: { recordId: true } });
    return new Set(rows.map((r) => r.recordId));
  };
  const out: PackageRecordRow[] = [];
  const live = { lt: end };
  const notBefore = (field: string) => ({ OR: [{ [field]: null }, { [field]: { gte: start } }] });

  if (types.includes("incident") && ids("incident").length) {
    const rows = await tx.incident.findMany({ where: { id: { in: ids("incident") }, openedAt: live, ...notBefore("resolvedAt") }, orderBy: { number: "asc" } });
    const breached = await breachedOf("incident", rows.map((r) => r.id));
    for (const r of rows)
      out.push({ ref: itsmRef("incident", r.number), type: "incident", title: r.title, status: r.status, level: `P${r.priority}${r.major ? " major" : ""}`, opened: iso(r.openedAt), closed: iso(r.resolvedAt), slaBreached: breached.has(r.id) });
  }
  if (types.includes("problem") && ids("problem").length) {
    const rows = await tx.problem.findMany({ where: { id: { in: ids("problem") }, openedAt: live, ...notBefore("closedAt") }, orderBy: { number: "asc" } });
    for (const r of rows) out.push({ ref: itsmRef("problem", r.number), type: "problem", title: r.title, status: r.status, level: `P${r.priority}`, opened: iso(r.openedAt), closed: iso(r.resolvedAt ?? r.closedAt), slaBreached: null });
  }
  if (types.includes("change") && ids("change").length) {
    const rows = await tx.changeRequest.findMany({ where: { id: { in: ids("change") }, createdAt: live, ...notBefore("closedAt") }, orderBy: { number: "asc" } });
    for (const r of rows) out.push({ ref: itsmRef("change", r.number), type: "change", title: r.title, status: r.status, level: `${r.type}/${r.riskLevel}`, opened: iso(r.submittedAt ?? r.createdAt), closed: iso(r.closedAt), slaBreached: null });
  }
  if (types.includes("patch") && ids("patch").length) {
    const rows = await tx.patch.findMany({ where: { id: { in: ids("patch") }, releasedAt: live, status: { not: "cancelled" }, ...notBefore("completedAt") }, orderBy: { number: "asc" } });
    for (const r of rows) out.push({ ref: itsmRef("patch", r.number), type: "patch", title: `${r.reference}: ${r.title}`, status: r.status, level: r.severity, opened: iso(r.releasedAt), closed: iso(r.completedAt), slaBreached: null });
  }
  if (types.includes("request") && ids("request").length) {
    const rows = await tx.serviceRequest.findMany({ where: { id: { in: ids("request") }, createdAt: live, ...notBefore("closedAt") }, include: { item: { select: { code: true } } }, orderBy: { number: "asc" } });
    const breached = await breachedOf("request", rows.map((r) => r.id));
    for (const r of rows) out.push({ ref: itsmRef("request", r.number), type: "request", title: r.item.code, status: r.status, level: "", opened: iso(r.createdAt), closed: iso(r.fulfilledAt ?? r.closedAt), slaBreached: breached.has(r.id) });
  }
  if (types.includes("ci") && ids("ci").length) {
    const rows = await tx.configurationItem.findMany({ where: { id: { in: ids("ci") }, status: { not: "retired" }, createdAt: live }, orderBy: { name: "asc" } });
    for (const r of rows) out.push({ ref: r.name, type: "ci", title: r.ciClass, status: r.status, level: r.criticality, opened: iso(r.createdAt), closed: iso(r.lastReconciledAt), slaBreached: null });
  }
  return out.slice(0, 20_000);
}

async function kpiRows(tx: Tx, controlId: string, month: MonthRef): Promise<PackageKpiRow[]> {
  const defs = await tx.kpiDefinition.findMany({
    where: { isActive: true, controls: { some: { controlId } } },
    include: { measurements: { where: { periodStart: new Date(`${month.firstDate}T00:00:00Z`) } } },
    orderBy: { code: "asc" },
  });
  return defs.map((d) => {
    const m = d.measurements[0];
    return {
      code: d.code,
      name: d.name as LocalizedText,
      unit: d.unit as KpiUnit,
      target: d.target,
      value: m?.value ?? null,
      numerator: m?.numerator ?? null,
      denominator: m?.denominator ?? null,
      status: kpiStatus({ direction: d.direction as KpiDirection, target: d.target, warning: d.warning }, m?.value ?? null),
    };
  });
}

const TYPE_NAMES: Record<string, LocalizedText> = {
  incident: { ar: "حادثة", en: "Incident" },
  problem: { ar: "مشكلة", en: "Problem" },
  change: { ar: "تغيير", en: "Change" },
  patch: { ar: "تحديث أمني", en: "Patch" },
  request: { ar: "طلب خدمة", en: "Service request" },
  ci: { ar: "عنصر إعدادات", en: "Configuration item" },
};
const STATUS_NAMES: Record<KpiStatus, string> = { met: "محقق / Met", warning: "تنبيه / Warning", missed: "غير محقق / Missed", no_target: "بلا مستهدف / No target", no_data: "لا بيانات / No data" };

function sheets(m: Omit<PackageManifest, "files" | "generatedAt" | "version">, generatedAt: string): SheetSpec[] {
  return [
    {
      name: "ملخص Summary",
      rtl: true,
      columns: [
        { key: "field", header: "البند / Field", width: 36 },
        { key: "value", header: "القيمة / Value", width: 70 },
      ],
      rows: [
        { field: "الجهة / Organisation", value: `${m.tenant.name.ar} / ${m.tenant.name.en}` },
        { field: "الضابط / Control", value: `${m.control.frameworkCode} ${m.control.code}: ${m.control.title.ar || m.control.title.en}` },
        { field: "حالة النص / Text status", value: m.control.textStatus },
        { field: "الفترة / Period", value: `${m.period.firstDate} → ${m.period.lastDate} (${m.period.timeZone})` },
        { field: "قواعد الربط / Bridge rules", value: m.rules.join(", ") },
        { field: "عدد السجلات / Records", value: m.records.length },
        ...Object.entries(m.counts).map(([type, n]) => ({ field: `${TYPE_NAMES[type]?.ar ?? type} / ${TYPE_NAMES[type]?.en ?? type}`, value: n })),
        { field: "بصمة المحتوى / Content SHA-256", value: m.contentSha256 },
        { field: "تاريخ الإنشاء / Generated", value: generatedAt },
      ],
    },
    {
      name: "المؤشرات KPIs",
      rtl: true,
      columns: [
        { key: "code", header: "الرمز / Code", width: 22 },
        { key: "name", header: "المؤشر / Indicator", width: 50 },
        { key: "unit", header: "الوحدة / Unit" },
        { key: "target", header: "المستهدف / Target" },
        { key: "value", header: "القيمة / Value" },
        { key: "numerator", header: "البسط / Numerator" },
        { key: "denominator", header: "المقام / Denominator" },
        { key: "status", header: "الحالة / Status", width: 24 },
      ],
      rows: m.kpis.map((k) => ({ ...k, name: `${k.name.ar} / ${k.name.en}`, status: STATUS_NAMES[k.status] })),
    },
    {
      name: "السجلات Records",
      rtl: true,
      columns: [
        { key: "ref", header: "المرجع / Ref", width: 16 },
        { key: "type", header: "النوع / Type", width: 18 },
        { key: "title", header: "العنوان / Title", width: 50 },
        { key: "status", header: "الحالة / Status", width: 16 },
        { key: "level", header: "الأولوية أو الخطورة / Level", width: 18 },
        { key: "opened", header: "الفتح / Opened", width: 24 },
        { key: "closed", header: "الإغلاق / Closed", width: 24 },
        { key: "slaBreached", header: "تجاوز المهلة / SLA breached", width: 16 },
      ],
      rows: m.records.map((r) => ({ ...r, type: TYPE_NAMES[r.type]?.ar ?? r.type, slaBreached: r.slaBreached === null ? "" : r.slaBreached ? "نعم / Yes" : "لا / No" })),
    },
  ];
}

function reportHtml(m: Omit<PackageManifest, "files">): string {
  const e = escapeHtml;
  const num = (v: number | null) => (v === null ? "—" : String(v));
  const kpis = m.kpis
    .map((k) => `<tr><td>${e(k.name.ar)}<div class="en">${e(k.name.en)}</div></td><td>${num(k.target)}</td><td><b>${num(k.value)}</b></td><td>${num(k.numerator)} / ${num(k.denominator)}</td><td class="s-${k.status}">${e(STATUS_NAMES[k.status])}</td></tr>`)
    .join("");
  const records = m.records
    .slice(0, 400)
    .map((r) => `<tr><td dir="ltr">${e(r.ref)}</td><td>${e(TYPE_NAMES[r.type]?.ar ?? r.type)}</td><td dir="auto">${e(r.title)}</td><td>${e(r.status)}</td><td>${e(r.level)}</td><td dir="ltr">${e(r.opened?.slice(0, 10) ?? "")}</td><td dir="ltr">${e(r.closed?.slice(0, 10) ?? "")}</td></tr>`)
    .join("");
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${e(m.control.code)} ${e(m.period.month)}</title>
<style>
body{font-family:"Noto Naskh Arabic","Noto Sans Arabic","DejaVu Sans",sans-serif;font-size:10pt;color:#00143c;margin:0}
h1{font-size:15pt;margin:0 0 4pt}h2{font-size:12pt;margin:14pt 0 6pt;border-bottom:1px solid #db9a2f}
.en{color:#3d4b6c;font-size:8.5pt;direction:ltr;text-align:start}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #e6d8cb;padding:3pt 4pt;vertical-align:top;text-align:start}th{background:#f8ebdd}
.meta td:first-child{width:30%;background:#fef5ee}.s-met{color:#1f6b3b}.s-warning{color:#7a4a00}.s-missed{color:#a32a16}
.note{margin-top:12pt;font-size:8.5pt;color:#3d4b6c}
</style></head><body>
<h1>حزمة أدلة إدارة خدمات تقنية المعلومات</h1><div class="en">ITSM evidence package</div>
<table class="meta">
<tr><td>الجهة <span class="en">Organisation</span></td><td>${e(m.tenant.name.ar)}</td></tr>
<tr><td>الضابط <span class="en">Control</span></td><td><span dir="ltr">${e(m.control.frameworkCode)} ${e(m.control.code)}</span> ${e(m.control.title.ar || m.control.title.en)}</td></tr>
<tr><td>حالة النص <span class="en">Text status</span></td><td>${e(m.control.textStatus)}</td></tr>
<tr><td>الفترة <span class="en">Period</span></td><td dir="ltr">${e(m.period.firstDate)} → ${e(m.period.lastDate)}</td></tr>
<tr><td>الإصدار <span class="en">Version</span></td><td>${m.version}</td></tr>
<tr><td>بصمة المحتوى <span class="en">Content SHA-256</span></td><td dir="ltr" style="font-size:7.5pt">${e(m.contentSha256)}</td></tr>
</table>
<h2>المؤشرات <span class="en">KPIs</span></h2>
<table><tr><th>المؤشر</th><th>المستهدف</th><th>القيمة</th><th>البسط / المقام</th><th>الحالة</th></tr>${kpis || `<tr><td colspan="5">—</td></tr>`}</table>
<h2>السجلات (${m.records.length}) <span class="en">Records</span></h2>
<table><tr><th>المرجع</th><th>النوع</th><th>العنوان</th><th>الحالة</th><th>المستوى</th><th>الفتح</th><th>الإغلاق</th></tr>${records || `<tr><td colspan="7">—</td></tr>`}</table>
${m.records.length > 400 ? `<p class="note">يعرض التقرير أول 400 سجل؛ القائمة الكاملة في ملف Excel. The full list is in the workbook.</p>` : ""}
<p class="note">أُنشئت هذه الحزمة آليًا في كيوبترا من سجلات إدارة الخدمات. بصمات الملفات في ملف البيان (manifest.json).<br>Generated by QuPetra from ITSM records. File hashes are in the manifest.</p>
</body></html>`;
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export interface PackageResult {
  controlId: string;
  controlCode: string;
  status: "created" | "unchanged" | "empty";
  packageId?: string;
  version?: number;
  evidenceId?: string | null;
  autoApproved?: boolean;
}

interface Target {
  controlId: string;
  rules: Array<{ id: string; code: string; recordType: ItsmRecordType }>;
}

async function packageTargets(tx: Tx): Promise<Target[]> {
  const rules = await tx.bridgeRule.findMany({ where: { isActive: true, packages: true }, orderBy: { code: "asc" } });
  const controls = await resolveControls(tx, rules.flatMap((r) => r.controlRefs));
  const byControl = new Map<string, Target>();
  for (const rule of rules)
    for (const ref of rule.controlRefs) {
      const controlId = controls.get(ref);
      if (!controlId) continue;
      const t = byControl.get(controlId) ?? { controlId, rules: [] };
      t.rules.push({ id: rule.id, code: rule.code, recordType: rule.recordType as ItsmRecordType });
      byControl.set(controlId, t);
    }
  return [...byControl.values()];
}

/** Who the evidence record is filed under: the person generating it, else the control's owner, else a tenant admin. */
async function packageAuthor(tx: Tx, controlId: string, actorId: string | null): Promise<string | null> {
  if (actorId) return actorId;
  const status = await tx.controlStatus.findFirst({ where: { controlId }, select: { ownerId: true } });
  if (status?.ownerId) return status.ownerId;
  return (await roleHolders(tx, "tenant_admin"))[0] ?? null;
}

async function generateIn(
  tx: Tx,
  tenantId: string,
  settings: TenantSettings,
  month: MonthRef,
  opts: { actorId: string | null; controlIds?: string[]; now: Date; force?: boolean },
): Promise<PackageResult[]> {
  await computeKpisIn(tx, tenantId, month, opts.now);
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { id: true, name: true } });
  const targets = (await packageTargets(tx)).filter((t) => !opts.controlIds || opts.controlIds.includes(t.controlId));
  const results: PackageResult[] = [];
  const store = fileStore();

  for (const target of targets) {
    const control = await tx.control.findUniqueOrThrow({
      where: { id: target.controlId },
      select: { id: true, code: true, title: true, textStatus: true, frameworkId: true, framework: { select: { code: true } } },
    });
    const types = [...new Set(target.rules.map((r) => r.recordType))];
    const [records, kpis] = await Promise.all([recordRows(tx, control.id, types, month), kpiRows(tx, control.id, month)]);
    if (!records.length && kpis.every((k) => k.value === null)) {
      results.push({ controlId: control.id, controlCode: control.code, status: "empty" });
      continue;
    }
    const counts: Record<string, number> = {};
    for (const r of records) counts[r.type] = (counts[r.type] ?? 0) + 1;
    const contentSha256 = sha(stableJson({ control: control.id, month: month.key, records, kpis }));
    const latest = await tx.evidencePackage.findFirst({ where: { controlId: control.id, periodStart: new Date(`${month.firstDate}T00:00:00Z`) }, orderBy: { version: "desc" } });
    if (latest && !opts.force && (latest.manifest as { contentSha256?: string }).contentSha256 === contentSha256) {
      results.push({ controlId: control.id, controlCode: control.code, status: "unchanged", packageId: latest.id, version: latest.version, evidenceId: latest.evidenceId });
      continue;
    }
    const version = (latest?.version ?? 0) + 1;
    const generatedAt = opts.now.toISOString();
    const base: Omit<PackageManifest, "files" | "generatedAt" | "version"> = {
      schema: MANIFEST_SCHEMA,
      tenant: { id: tenant.id, name: tenant.name as LocalizedText },
      control: { id: control.id, frameworkCode: control.framework.code, code: control.code, title: control.title as LocalizedText, textStatus: control.textStatus },
      period: { month: month.key, firstDate: month.firstDate, lastDate: month.lastDate, timeZone: settings.timeZone },
      generatedBy: opts.actorId,
      rules: target.rules.map((r) => r.code),
      contentSha256,
      counts,
      kpis,
      records,
      notes: [
        "Generated by QuPetra from ITSM records tagged to this control by bridge rules.",
        `Control text status: ${control.textStatus}. QuPetra does not present working text as official.`,
      ],
    };

    const baseName = `ITSM-${control.framework.code}-${control.code}-${month.key}-v${version}`;
    const files: PackageManifest["files"] = [];
    const xlsx = await buildWorkbook(sheets(base, generatedAt), { title: baseName, created: opts.now });
    const xlsxSha = sha256Hex(xlsx);
    const xlsxKey = `tenants/${tenantId}/packages/${xlsxSha}.xlsx`;
    await store.putIfAbsent(xlsxKey, xlsx, XLSX_MIME);
    files.push({ name: `${baseName}.xlsx`, key: xlsxKey, sha256: xlsxSha, bytes: xlsx.byteLength, mimeType: XLSX_MIME });

    const pdf = await renderPdf(reportHtml({ ...base, generatedAt, version }), config().PDF_CHROMIUM_PATH);
    let pdfKey: string | null = null;
    if (pdf) {
      const pdfSha = sha256Hex(pdf);
      pdfKey = `tenants/${tenantId}/packages/${pdfSha}.pdf`;
      await store.putIfAbsent(pdfKey, pdf, "application/pdf");
      files.push({ name: `${baseName}.pdf`, key: pdfKey, sha256: pdfSha, bytes: pdf.byteLength, mimeType: "application/pdf" });
    }

    const manifest: PackageManifest = { ...base, version, generatedAt, files };
    const manifestBytes = new TextEncoder().encode(stableJson(manifest));
    const manifestSha = sha256Hex(manifestBytes);
    const manifestKey = `tenants/${tenantId}/packages/${manifestSha}.json`;
    await store.putIfAbsent(manifestKey, manifestBytes, "application/json");

    const packageId = newId();
    const author = await packageAuthor(tx, control.id, opts.actorId);
    // Auto-approval needs at least one measured KPI and none below target; a KPI with nothing to
    // measure this month (no major incident, say) does not block it.
    const kpisMet = kpis.some((k) => k.value !== null) && kpis.every((k) => k.status === "met" || k.status === "no_target" || k.status === "no_data");
    const autoApprove = settings.itsm.packages.autoApprove && kpisMet && !!author;
    let evidenceId: string | null = null;
    if (author) {
      evidenceId = newId();
      const criteria = await tx.maturityCriterion.findMany({
        where: { code: { in: [...PACKAGE_CRITERIA] }, model: { frameworkId: control.frameworkId }, OR: [{ controlId: null }, { controlId: control.id }] },
        select: { id: true },
      });
      await tx.evidence.create({
        data: {
          id: evidenceId,
          tenantId,
          number: await nextNumbers(tx, tenantId, "evidence"),
          title: `حزمة أدلة ITSM: ${control.code} (${month.key})`,
          description: `ITSM evidence package v${version} for ${control.framework.code} ${control.code}, ${month.firstDate} to ${month.lastDate}. Manifest SHA-256 ${manifestSha}.`,
          kind: "itsm_package",
          status: autoApprove ? "approved" : "submitted",
          storageKey: xlsxKey,
          sha256: xlsxSha,
          fileName: `${baseName}.xlsx`,
          mimeType: XLSX_MIME,
          sizeBytes: xlsx.byteLength,
          externalRef: `package:${packageId}`,
          periodStart: new Date(`${month.firstDate}T00:00:00Z`),
          periodEnd: new Date(`${month.lastDate}T00:00:00Z`),
          createdById: author,
          submittedById: author,
          submittedAt: opts.now,
          ...(autoApprove ? { decidedAt: opts.now } : {}),
        },
      });
      await tx.evidenceControl.createMany({
        data: (criteria.length ? criteria.map((c) => c.id) : [null]).map((criterionId) => ({ id: newId(), tenantId, evidenceId: evidenceId!, controlId: control.id, criterionId })),
      });
    }
    await tx.evidencePackage.create({
      data: {
        id: packageId,
        tenantId,
        controlId: control.id,
        ruleId: target.rules[0]?.id ?? null,
        periodStart: new Date(`${month.firstDate}T00:00:00Z`),
        periodEnd: new Date(`${month.lastDate}T00:00:00Z`),
        status: autoApprove ? "approved" : evidenceId ? "submitted" : "generated",
        manifest: manifest as object,
        manifestSha256: manifestSha,
        manifestKey,
        pdfKey,
        xlsxKey,
        evidenceId,
        version,
        generatedById: opts.actorId,
        createdAt: opts.now,
      },
    });
    if (autoApprove) await recomputeEvidenceLevels(tx, { tenantId, settings, membershipId: null }, [control.id], opts.now);
    results.push({ controlId: control.id, controlCode: control.code, status: "created", packageId, version, evidenceId, autoApproved: autoApprove });
  }
  return results;
}

/** Worker entry point: last month's packages for every covered control. */
export async function generateMonthlyPackages(tenantId: string, month: string, now: Date = new Date()): Promise<PackageResult[]> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const settings = await tenantSettings(tx, tenantId);
      return generateIn(tx, tenantId, settings, monthRef(month, settings.timeZone), { actorId: null, now });
    },
    { timeoutMs: 300_000 },
  );
}

/**
 * The daily ITSM reporting job: refreshes the current month's KPIs and, on the tenant's package
 * day, closes last month (final KPIs, then packages). Idempotent: unchanged packages are skipped.
 */
export async function runItsmReporting(tenantId: string, now: Date = new Date()): Promise<Record<string, number>> {
  const settings = await withTenant(systemContext(tenantId), (tx) => tenantSettings(tx, tenantId));
  const today = localDate(now, settings.timeZone);
  const kpis = await computeKpis(tenantId, today.slice(0, 7), now);
  let packages = 0;
  if (Number(today.slice(8, 10)) === settings.itsm.packages.dayOfMonth) {
    const results = await generateMonthlyPackages(tenantId, previousMonth(now, settings.timeZone), now);
    packages = results.filter((r) => r.status === "created").length;
  }
  return { kpis: kpis.length, packages };
}

/** Generates (or regenerates, when the records changed) packages on request. */
export async function generatePackages(
  ctx: RequestContext,
  month: string,
  opts: { controlIds?: string[]; force?: boolean } = {},
  now: Date = new Date(),
): Promise<PackageResult[]> {
  requirePermission(ctx, "kpi:manage");
  return withContext(
    ctx,
    (tx) => generateIn(tx, ctx.tenantId, ctx.settings, monthRef(month, ctx.settings.timeZone), { actorId: ctx.membershipId, now, ...opts }),
    { timeoutMs: 300_000 },
  );
}

export interface PackageView {
  id: string;
  controlId: string;
  controlCode: string;
  frameworkCode: string;
  month: string;
  version: number;
  status: string;
  evidenceId: string | null;
  evidenceStatus: string | null;
  manifestSha256: string;
  records: number;
  kpis: Array<{ code: string; value: number | null; status: KpiStatus }>;
  files: PackageManifest["files"];
  generatedAt: string;
}

function packageView(row: {
  id: string;
  controlId: string;
  version: number;
  status: string;
  evidenceId: string | null;
  manifestSha256: string;
  manifest: unknown;
  createdAt: Date;
  control: { code: string; framework: { code: string } };
}, evidenceStatus: string | null): PackageView {
  const m = row.manifest as PackageManifest;
  return {
    id: row.id,
    controlId: row.controlId,
    controlCode: row.control.code,
    frameworkCode: row.control.framework.code,
    month: m.period.month,
    version: row.version,
    // The evidence review decides the outcome; the package mirrors it.
    status: evidenceStatus === "approved" || evidenceStatus === "rejected" ? evidenceStatus : row.status,
    evidenceId: row.evidenceId,
    evidenceStatus,
    manifestSha256: row.manifestSha256,
    records: m.records.length,
    kpis: m.kpis.map((k) => ({ code: k.code, value: k.value, status: k.status })),
    files: [...m.files, { name: "manifest.json", key: "", sha256: row.manifestSha256, bytes: 0, mimeType: "application/json" }],
    generatedAt: m.generatedAt,
  };
}

/** Packages, newest first; for one control when `controlId` is given. */
export async function listPackages(ctx: RequestContext, filter: { controlId?: string; month?: string } = {}): Promise<PackageView[]> {
  requirePermission(ctx, "kpi:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.evidencePackage.findMany({
      where: { ...(filter.controlId ? { controlId: filter.controlId } : {}), ...(filter.month ? { periodStart: new Date(`${filter.month}-01T00:00:00Z`) } : {}) },
      include: { control: { select: { code: true, framework: { select: { code: true } } } } },
      orderBy: [{ periodStart: "desc" }, { version: "desc" }],
      take: 200,
    });
    const evidence = await tx.evidence.findMany({ where: { id: { in: rows.map((r) => r.evidenceId).filter((e): e is string => !!e) } }, select: { id: true, status: true } });
    const status = new Map(evidence.map((e) => [e.id, e.status]));
    return rows.map((r) => packageView(r, r.evidenceId ? (status.get(r.evidenceId) ?? null) : null));
  });
}

/** One of a package's files, for download; checked against the manifest hash on the way out. */
export async function packageFile(ctx: RequestContext, id: string, kind: "xlsx" | "pdf" | "manifest"): Promise<{ bytes: Buffer; fileName: string; mimeType: string; sha256: string }> {
  requirePermission(ctx, "kpi:read");
  const row = await withContext(ctx, (tx) => tx.evidencePackage.findUnique({ where: { id } }));
  if (!row) throw new NotFoundError("Evidence package");
  const m = row.manifest as unknown as PackageManifest;
  const base = `ITSM-${m.control.frameworkCode}-${m.control.code}-${m.period.month}-v${row.version}`;
  const key = kind === "xlsx" ? row.xlsxKey : kind === "pdf" ? row.pdfKey : row.manifestKey;
  if (!key) throw new NotFoundError("Package file");
  const bytes = await fileStore().get(key);
  const digest = sha256Hex(bytes);
  const expected = kind === "manifest" ? row.manifestSha256 : m.files.find((f) => f.key === key)?.sha256;
  if (digest !== expected) throw new Error(`Package file ${key} does not match its recorded hash`);
  return {
    bytes,
    fileName: kind === "manifest" ? `${base}.manifest.json` : `${base}.${kind}`,
    mimeType: kind === "xlsx" ? XLSX_MIME : kind === "pdf" ? "application/pdf" : "application/json",
    sha256: digest,
  };
}
