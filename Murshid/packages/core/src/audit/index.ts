import type { LocalizedText } from "@murshid/shared";
import { requirePermission, withContext, type RequestContext } from "../context";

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
  action?: string;
  entityType?: string;
  actorId?: string;
}

export async function listAuditEntries(
  ctx: RequestContext,
  query: AuditQuery = {},
): Promise<{ entries: AuditEntry[]; nextBefore: string | null }> {
  requirePermission(ctx, "audit:read");
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  return withContext(ctx, async (tx) => {
    const rows = await tx.auditLog.findMany({
      where: {
        ...(query.before ? { id: { lt: BigInt(query.before) } } : {}),
        ...(query.action ? { action: { startsWith: query.action } } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
        ...(query.actorId ? { actorId: query.actorId } : {}),
      },
      orderBy: { id: "desc" },
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    // Names only for people who belong to this tenant (RLS on memberships).
    const actorIds = [...new Set(page.map((r) => r.actorId).filter((x): x is string => !!x))];
    const members = await tx.tenantMembership.findMany({
      where: { userId: { in: actorIds } },
      select: { userId: true, user: { select: { name: true } } },
    });
    const names = new Map(members.map((m) => [m.userId, m.user.name]));
    return {
      nextBefore: rows.length > limit ? page[page.length - 1]!.id.toString() : null,
      entries: page.map((r) => ({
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
      })),
    };
  });
}

export interface ChainStatus {
  checked: number;
  firstBrokenId: string | null;
  verifiedAt: Date;
}

/** Recomputes the tenant's hash chain. */
export async function verifyAuditChain(ctx: RequestContext): Promise<ChainStatus> {
  requirePermission(ctx, "audit:read");
  const [row] = await withContext(
    ctx,
    (tx) =>
      tx.$queryRaw<
        Array<{ checked: bigint; first_broken_id: bigint | null }>
      >`SELECT * FROM app.audit_verify()`,
  );
  return {
    checked: Number(row?.checked ?? 0),
    firstBrokenId: row?.first_broken_id?.toString() ?? null,
    verifiedAt: new Date(),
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
