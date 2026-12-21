import type { Prisma, Tx } from "@murshid/db";
import { buildWorkbook } from "@murshid/integrations";
import { addDays, zonedInstant, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { audit, requirePermission, withContext, type RequestContext } from "../context";

export interface AuditEntry {
  id: string;
  occurredAt: Date;
  actorType: string;
  /** name is null for actors outside this tenant (platform administrators, deleted members). */
  actor: { id: string; name: string | null } | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  changedFields: string[];
  reason: string | null;
  metadata: unknown;
  before: unknown;
  after: unknown;
  ip: string | null;
  requestId: string | null;
}

export interface AuditQuery {
  /** Return entries older than this id (keyset pagination). */
  before?: string;
  limit?: number;
  /** Action prefix, e.g. "auth." or "task.update". */
  action?: string;
  entityType?: string;
  entityId?: string;
  /** The actor's user id. */
  actorId?: string;
  /** First and last day of the period (YYYY-MM-DD, in the tenant's time zone), both included. */
  from?: string;
  to?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The Prisma filter for a query; dates are whole days in the tenant's time zone. */
function auditWhere(query: AuditQuery, timeZone: string): Prisma.AuditLogWhereInput {
  const from = query.from && DAY.test(query.from) ? zonedInstant(query.from, 0, timeZone) : null;
  const to = query.to && DAY.test(query.to) ? zonedInstant(addDays(query.to, 1), 0, timeZone) : null;
  return {
    ...(query.before && /^\d+$/.test(query.before) ? { id: { lt: BigInt(query.before) } } : {}),
    ...(query.action ? { action: { startsWith: query.action } } : {}),
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.entityId ? { entityId: query.entityId } : {}),
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(from || to ? { occurredAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : {}),
  };
}

type AuditRow = Awaited<ReturnType<Tx["auditLog"]["findMany"]>>[number];

async function toEntries(tx: Tx, rows: AuditRow[]): Promise<AuditEntry[]> {
  // Names only for people who belong to this tenant (RLS on memberships).
  const actorIds = [...new Set(rows.map((r) => r.actorId).filter((x): x is string => !!x))];
  const members = actorIds.length
    ? await tx.tenantMembership.findMany({ where: { userId: { in: actorIds } }, select: { userId: true, user: { select: { name: true } } } })
    : [];
  const names = new Map(members.map((m) => [m.userId, m.user.name]));
  return rows.map((r) => ({
    id: r.id.toString(),
    occurredAt: r.occurredAt,
    actorType: r.actorType,
    actor: r.actorId ? { id: r.actorId, name: names.get(r.actorId) ?? null } : null,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    changedFields: r.changedFields,
    reason: r.reason,
    metadata: r.metadata,
    before: r.before,
    after: r.after,
    ip: r.ip,
    requestId: r.requestId,
  }));
}

export async function listAuditEntries(
  ctx: RequestContext,
  query: AuditQuery = {},
): Promise<{ entries: AuditEntry[]; nextBefore: string | null }> {
  requirePermission(ctx, "audit:read");
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  return withContext(ctx, async (tx) => {
    const rows = await tx.auditLog.findMany({ where: auditWhere(query, ctx.settings.timeZone), orderBy: { id: "desc" }, take: limit + 1 });
    const page = rows.slice(0, limit);
    return {
      nextBefore: rows.length > limit ? page[page.length - 1]!.id.toString() : null,
      entries: await toEntries(tx, page),
    };
  });
}

/** Every entry about one record, oldest first: the record's history. */
export async function recordHistory(ctx: RequestContext, entityType: string, entityId: string, limit = 500): Promise<AuditEntry[]> {
  requirePermission(ctx, "audit:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.auditLog.findMany({ where: { entityType, entityId }, orderBy: { id: "asc" }, take: Math.min(Math.max(limit, 1), 2000) });
    return toEntries(tx, rows);
  });
}

export interface AuditFilterOptions {
  entityTypes: string[];
  actors: Array<{ id: string; name: string }>;
}

/** What the viewer's filters offer: record types in this tenant's log, and its members. */
export async function auditFilterOptions(ctx: RequestContext): Promise<AuditFilterOptions> {
  requirePermission(ctx, "audit:read");
  return withContext(ctx, async (tx) => {
    // The distinct record types, one index probe per type (a "loose index scan" on
    // (tenant_id, entity_type, entity_id)): a plain DISTINCT reads every entry in the log.
    const [types, members] = await Promise.all([
      tx.$queryRaw<Array<{ entity_type: string }>>`
        WITH RECURSIVE types AS (
          (SELECT entity_type FROM app.audit_log
            WHERE tenant_id = app.current_tenant_id() AND entity_type IS NOT NULL ORDER BY entity_type LIMIT 1)
          UNION ALL
          SELECT (SELECT a.entity_type FROM app.audit_log a
                   WHERE a.tenant_id = app.current_tenant_id() AND a.entity_type > types.entity_type
                   ORDER BY a.entity_type LIMIT 1)
            FROM types WHERE types.entity_type IS NOT NULL)
        SELECT entity_type FROM types WHERE entity_type IS NOT NULL`,
      tx.tenantMembership.findMany({ select: { userId: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } }),
    ]);
    return {
      entityTypes: types.map((t) => t.entity_type),
      actors: members.map((m) => ({ id: m.userId, name: m.user.name })),
    };
  });
}

export const AUDIT_EXPORT_LIMIT = 10_000;

export const AuditExportSchema = z.object({
  format: z.enum(["csv", "xlsx"]),
  lang: z.enum(["ar", "en"]),
});

export interface AuditExportFile {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  rows: number;
  truncated: boolean;
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value);
  // Neutralise spreadsheet formulas (CSV injection) and quote every cell.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * The filtered log as CSV or XLSX (newest first, at most AUDIT_EXPORT_LIMIT entries). The export
 * itself is written to the log, with the filter used, before the file is returned.
 */
export async function exportAuditEntries(ctx: RequestContext, query: AuditQuery, raw: z.input<typeof AuditExportSchema>, now: Date = new Date()): Promise<AuditExportFile> {
  requirePermission(ctx, "audit:export");
  const opts = AuditExportSchema.parse(raw);
  const { entries, truncated } = await withContext(ctx, async (tx) => {
    const rows = await tx.auditLog.findMany({ where: auditWhere({ ...query, before: undefined }, ctx.settings.timeZone), orderBy: { id: "desc" }, take: AUDIT_EXPORT_LIMIT + 1 });
    const entries = await toEntries(tx, rows.slice(0, AUDIT_EXPORT_LIMIT));
    await audit(tx, ctx, {
      action: "audit.exported",
      entityType: "audit_log",
      entityId: null,
      metadata: { format: opts.format, filter: { ...query, before: undefined }, rows: entries.length, truncated: rows.length > AUDIT_EXPORT_LIMIT },
    });
    return { entries, truncated: rows.length > AUDIT_EXPORT_LIMIT };
  });
  const ar = opts.lang === "ar";
  const columns = [
    { key: "id", header: ar ? "الرقم" : "ID", width: 10 },
    { key: "occurredAt", header: ar ? "الوقت (UTC)" : "Time (UTC)", width: 22 },
    { key: "actorType", header: ar ? "نوع المنفّذ" : "Actor type", width: 10 },
    { key: "actor", header: ar ? "المنفّذ" : "Actor", width: 24 },
    { key: "action", header: ar ? "الإجراء" : "Action", width: 28 },
    { key: "label", header: ar ? "الوصف" : "Description", width: 28 },
    { key: "entityType", header: ar ? "نوع السجل" : "Record type", width: 18 },
    { key: "entityId", header: ar ? "معرّف السجل" : "Record ID", width: 38 },
    { key: "changedFields", header: ar ? "الحقول المتغيرة" : "Changed fields", width: 30 },
    { key: "reason", header: ar ? "السبب" : "Reason", width: 30 },
    { key: "metadata", header: ar ? "بيانات إضافية" : "Metadata", width: 40 },
    { key: "ip", header: "IP", width: 16 },
    { key: "requestId", header: ar ? "معرّف الطلب" : "Request ID", width: 24 },
  ];
  const rows = entries.map((e) => ({
    id: e.id,
    occurredAt: e.occurredAt.toISOString(),
    actorType: e.actorType,
    actor: e.actor?.name ?? e.actor?.id ?? "",
    action: e.action,
    label: auditActionLabel(e.action)?.[opts.lang] ?? "",
    entityType: e.entityType ?? "",
    entityId: e.entityId ?? "",
    changedFields: e.changedFields.join(", "),
    reason: e.reason ?? "",
    metadata: e.metadata == null ? "" : JSON.stringify(e.metadata),
    ip: e.ip ?? "",
    requestId: e.requestId ?? "",
  }));
  const stamp = now.toISOString().slice(0, 10);
  if (opts.format === "csv") {
    const lines = [columns.map((c) => csvCell(c.header)).join(","), ...rows.map((r) => columns.map((c) => csvCell(r[c.key as keyof typeof r])).join(","))];
    // A byte-order mark so spreadsheet programs read the Arabic as UTF-8.
    const bytes = new TextEncoder().encode(`\uFEFF${lines.join("\r\n")}\r\n`);
    return { bytes, fileName: `audit-log-${stamp}.csv`, mimeType: "text/csv; charset=utf-8", rows: rows.length, truncated };
  }
  const bytes = await buildWorkbook([{ name: ar ? "سجل التدقيق" : "Audit log", rtl: ar, columns, rows }], { title: ar ? "سجل التدقيق" : "Audit log", created: now });
  return { bytes, fileName: `audit-log-${stamp}.xlsx`, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", rows: rows.length, truncated };
}

export interface ChainStatus {
  /** Entries known intact: the last full check's count plus the entries re-hashed now. */
  checked: number;
  firstBrokenId: string | null;
  /** When the last full check ran (nightly, or on request); null before the first one. */
  fullCheckAt: Date | null;
  /** Entries written after the last full check, re-hashed for this answer. */
  recentChecked: number;
}

/**
 * The tenant's hash chain as the audit viewer shows it: the last full check (its checkpoint must
 * still match its entry) plus a re-hash of everything written since. Costs the same however long
 * the log grows; with no checkpoint yet, it checks the whole chain.
 */
export async function verifyAuditChain(ctx: RequestContext): Promise<ChainStatus> {
  requirePermission(ctx, "audit:read");
  const [row] = await withContext(
    ctx,
    (tx) =>
      tx.$queryRaw<
        Array<{ full_checked: bigint | null; full_verified_at: Date | null; recent_checked: bigint; first_broken_id: bigint | null }>
      >`SELECT * FROM app.audit_verify_recent()`,
  );
  const recent = Number(row?.recent_checked ?? 0);
  return {
    checked: Number(row?.full_checked ?? 0) + recent,
    firstBrokenId: row?.first_broken_id?.toString() ?? null,
    fullCheckAt: row?.full_verified_at ?? null,
    recentChecked: recent,
  };
}

export interface FullChainCheck {
  checked: number;
  firstBrokenId: string | null;
  verifiedAt: Date;
}

/**
 * Re-hashes the tenant's whole chain now and saves the result as its checkpoint (the nightly job
 * does the same). Runs in the caller's tenant context; the database computes every saved value.
 */
export async function runFullAuditCheck(ctx: RequestContext): Promise<FullChainCheck> {
  requirePermission(ctx, "audit:read");
  return withContext(ctx, (tx) => fullAuditCheck(tx));
}

/** The full check inside an open tenant transaction (the nightly job opens its own). */
export async function fullAuditCheck(tx: Tx): Promise<FullChainCheck> {
  const [row] = await tx.$queryRaw<
    Array<{ checked: bigint; first_broken_id: bigint | null; verified_at: Date }>
  >`SELECT * FROM app.audit_checkpoint_refresh()`;
  return {
    checked: Number(row?.checked ?? 0),
    firstBrokenId: row?.first_broken_id?.toString() ?? null,
    verifiedAt: row?.verified_at ?? new Date(),
  };
}

export const AUDIT_ACTION_LABELS: Record<string, LocalizedText> = {
  "auth.sign_in": { ar: "تسجيل دخول", en: "Signed in" },
  "auth.sign_out": { ar: "تسجيل خروج", en: "Signed out" },
  "auth.sign_in_failed": { ar: "محاولة دخول فاشلة", en: "Failed sign-in" },
  "auth.locked_out": { ar: "قفل الحساب", en: "Account locked" },
  "auth.session_expired": { ar: "انتهاء الجلسة", en: "Session expired" },
  "auth.jit_provisioned": { ar: "إنشاء حساب عبر الدخول الموحّد", en: "Provisioned by SSO" },
  "auth.tenant_switched": { ar: "تبديل المنشأة", en: "Switched organization" },
  "sod.override": { ar: "تجاوز فصل المهام", en: "Segregation-of-duties override" },
  "sso.provider_registered": { ar: "تسجيل مزوّد هوية", en: "Identity provider registered" },
  "report.exported": { ar: "تصدير تقرير", en: "Report exported" },
  "document.exported": { ar: "تنزيل وثيقة", en: "Document downloaded" },
  "audit.exported": { ar: "تصدير سجل التدقيق", en: "Audit log exported" },
};

/** Record types that row-level audit triggers write, for readable "<record> created" labels. */
export const AUDIT_ENTITY_LABELS: Record<string, LocalizedText> = {
  tenant: { ar: "المنشأة", en: "Organization" },
  tenant_membership: { ar: "عضوية", en: "Membership" },
  role: { ar: "دور", en: "Role" },
  role_assignment: { ar: "إسناد دور", en: "Role assignment" },
  department: { ar: "إدارة", en: "Department" },
  user_group: { ar: "مجموعة", en: "Group" },
  group_member: { ar: "عضو مجموعة", en: "Group member" },
  user_profile: { ar: "ملف شخصي", en: "Profile" },
  profile_skill: { ar: "مهارة", en: "Skill" },
  skill: { ar: "مهارة", en: "Skill" },
  certification: { ar: "شهادة مهنية", en: "Certification" },
  tenant_sso_config: { ar: "إعداد الدخول الموحّد", en: "SSO configuration" },
  break_glass_grant: { ar: "وصول طوارئ", en: "Break-glass grant" },
  framework: { ar: "إطار تنظيمي", en: "Framework" },
  framework_domain: { ar: "مجال", en: "Domain" },
  control: { ar: "ضابط", en: "Control" },
  control_requirement: { ar: "متطلب", en: "Requirement" },
  control_mapping: { ar: "ربط ضوابط", en: "Control mapping" },
  maturity_model: { ar: "نموذج نضج", en: "Maturity model" },
  maturity_level: { ar: "مستوى نضج", en: "Maturity level" },
  maturity_criterion: { ar: "معيار نضج", en: "Maturity criterion" },
  framework_import: { ar: "استيراد حزمة", en: "Pack import" },
  task: { ar: "مهمة", en: "Task" },
  evidence: { ar: "دليل", en: "Evidence" },
  roadmap: { ar: "خريطة طريق", en: "Roadmap" },
  approval_request: { ar: "طلب موافقة", en: "Approval request" },
  template: { ar: "قالب", en: "Template" },
  template_version: { ar: "إصدار قالب", en: "Template version" },
  generated_document: { ar: "وثيقة", en: "Document" },
  document_version: { ar: "إصدار وثيقة", en: "Document version" },
  inspection: { ar: "تفتيش تجريبي", en: "Mock inspection" },
  inspection_item: { ar: "بند تفتيش", en: "Inspection item" },
  inspection_gap: { ar: "فجوة تفتيش", en: "Inspection gap" },
  regulatory_update: { ar: "مستجد تنظيمي", en: "Regulatory update" },
  regulatory_impact: { ar: "أثر تنظيمي", en: "Regulatory impact" },
};

const OPERATION_LABELS: Record<string, { ar: (e: string) => string; en: (e: string) => string }> = {
  insert: { ar: (e) => `إضافة ${e}`, en: (e) => `${e} created` },
  update: { ar: (e) => `تعديل ${e}`, en: (e) => `${e} updated` },
  delete: { ar: (e) => `حذف ${e}`, en: (e) => `${e} deleted` },
};

/** Readable label for an audit action, or null when there is none (the raw code is shown). */
export function auditActionLabel(action: string): LocalizedText | null {
  const known = AUDIT_ACTION_LABELS[action];
  if (known) return known;
  const dot = action.lastIndexOf(".");
  const entity = AUDIT_ENTITY_LABELS[action.slice(0, dot)];
  const op = OPERATION_LABELS[action.slice(dot + 1)];
  return entity && op ? { ar: op.ar(entity.ar), en: op.en(entity.en) } : null;
}

/** The name of a record type for the viewer, or null when it has none. */
export function auditEntityLabel(entityType: string): LocalizedText | null {
  return AUDIT_ENTITY_LABELS[entityType] ?? null;
}
