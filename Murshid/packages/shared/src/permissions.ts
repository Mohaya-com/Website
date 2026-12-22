/**
 * Permission catalogue and system roles (docs/ARCHITECTURE.md §6).
 *
 * A permission is "<resource>:<action>". A role is a bundle of permissions. System roles are
 * seeded as global rows (tenant_id NULL); tenants can add custom roles from the same catalogue.
 * Permissions for later phases are defined now so the role model does not change shape.
 */

export const PERMISSIONS = [
  // Tenant administration
  "tenant:manage",
  "user:read",
  "user:manage",
  "role:manage",
  "group:manage",
  "sso:manage",
  "settings:manage",
  /** The setup wizard: also creates the evidence and tasks the admin decides on in it (ADR 0031). */
  "setup:run",
  "ai:configure",
  "integration:manage",
  // Audit
  "audit:read",
  "audit:export",
  // Frameworks and knowledge
  "framework:read",
  "framework:import",
  "knowledge:read",
  "knowledge:manage",
  // Assessment and planning
  "assessment:read",
  "assessment:manage",
  "assessment:confirm",
  "advisor:use",
  "roadmap:read",
  "roadmap:manage",
  "roadmap:approve",
  // Tasks
  "task:read",
  "task:create",
  "task:update",
  "task:assign",
  "task:assign_override",
  "task:execute",
  // Evidence
  "evidence:read",
  "evidence:submit",
  "evidence:approve",
  "evidence:test",
  // Templates and documents
  "template:read",
  "template:manage",
  "document:approve",
  // Reporting, inspection, regulatory watch, KPIs
  "report:read",
  "report:export",
  "inspection:run",
  "regulatory:manage",
  "regulatory:approve",
  "kpi:read",
  "kpi:manage",
  // ITSM
  "itsm.incident:read",
  "itsm.incident:manage",
  "itsm.problem:read",
  "itsm.problem:manage",
  "itsm.change:read",
  "itsm.change:manage",
  "itsm.change:approve",
  "itsm.cab:manage",
  "itsm.request:submit",
  "itsm.request:manage",
  "itsm.catalog:manage",
  "itsm.cmdb:read",
  "itsm.cmdb:manage",
  "itsm.sla:manage",
  "itsm.kb:read",
  "itsm.kb:manage",
  // Segregation of duties and benchmarking
  "sod:override",
  "benchmark:read",
  "benchmark:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

const READ_ALL: Permission[] = PERMISSIONS.filter((p) => p.endsWith(":read"));

export interface SystemRoleDefinition {
  key: SystemRoleKey;
  name: { ar: string; en: string };
  description: { ar: string; en: string };
  permissions: Permission[];
  /** Privileged roles require TOTP when MFA_REQUIRED_FOR_PRIVILEGED is on. */
  privileged: boolean;
}

export const SYSTEM_ROLE_KEYS = [
  "tenant_admin",
  "cro_cco",
  "cio",
  "pmo",
  "domain_owner",
  "control_owner",
  "task_executor",
  "reviewer",
  "internal_auditor",
  "external_consultant",
  "service_desk_agent",
  "change_manager",
  "cab_member",
  "problem_manager",
  "itsm_resolver",
] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

const uniq = (perms: Permission[]): Permission[] => [...new Set(perms)].sort();

export const SYSTEM_ROLES: Record<SystemRoleKey, SystemRoleDefinition> = {
  tenant_admin: {
    key: "tenant_admin",
    name: { ar: "مسؤول المنشأة", en: "Tenant Admin" },
    description: {
      ar: "إدارة المستخدمين والمجموعات والأدوار والدخول الموحد وإعدادات المنشأة.",
      en: "Users, groups, roles, SSO and tenant settings.",
    },
    privileged: true,
    permissions: uniq([
      "itsm.request:submit",
      ...READ_ALL,
      "tenant:manage",
      "user:manage",
      "role:manage",
      "group:manage",
      "sso:manage",
      "settings:manage",
      "setup:run",
      "ai:configure",
      "integration:manage",
      "benchmark:manage",
      "audit:export",
      "framework:import",
      "knowledge:manage",
      "itsm.sla:manage",
      "itsm.catalog:manage",
      "itsm.cmdb:manage",
    ]),
  },
  cro_cco: {
    key: "cro_cco",
    name: { ar: "رئيس المخاطر / رئيس الالتزام", en: "CRO / Chief Compliance Officer" },
    description: {
      ar: "اطلاع على كل شيء، واعتماد خرائط الطريق والأثر التنظيمي، وتصدير التقارير.",
      en: "Reads everything; approves roadmaps and regulatory impacts; exports reports.",
    },
    privileged: true,
    permissions: uniq([
      "itsm.request:submit",
      ...READ_ALL,
      "roadmap:approve",
      "regulatory:approve",
      "regulatory:manage",
      "document:approve",
      "inspection:run",
      "report:export",
      "audit:export",
      "advisor:use",
    ]),
  },
  cio: {
    key: "cio",
    name: { ar: "الرئيس التنفيذي للتقنية", en: "CIO" },
    description: {
      ar: "اعتماد خرائط الطريق والخطط المقترحة، ولوحات القيادة، وإعادة توزيع العمل.",
      en: "Approves roadmaps and AI plans; executive dashboards; reallocates work.",
    },
    privileged: true,
    permissions: uniq([
      "itsm.request:submit",
      ...READ_ALL,
      "roadmap:approve",
      "task:assign",
      "task:assign_override",
      "report:export",
      "advisor:use",
      "itsm.change:approve",
      "document:approve",
    ]),
  },
  pmo: {
    key: "pmo",
    name: { ar: "مكتب التحول / إدارة المشاريع", en: "Transformation Office / PMO" },
    description: {
      ar: "إدارة خرائط الطريق والمهام، وجهة التصعيد، وتعديل الإسناد مع توثيق السبب.",
      en: "Manages roadmaps and tasks; escalation target; overrides assignments with a logged reason.",
    },
    privileged: true,
    permissions: uniq([
      "itsm.request:submit",
      ...READ_ALL,
      "roadmap:manage",
      "task:create",
      "task:update",
      "task:assign",
      "task:assign_override",
      "report:export",
      "advisor:use",
      "kpi:manage",
      "template:manage",
      "inspection:run",
      "regulatory:manage",
    ]),
  },
  domain_owner: {
    key: "domain_owner",
    name: { ar: "مالك المجال", en: "Domain Owner" },
    description: {
      ar: "يملك الضوابط ضمن نطاقه، ويسند المهام ويعتمد الأدلة داخل النطاق.",
      en: "Owns the controls in their scope; assigns and approves evidence within scope.",
    },
    privileged: false,
    permissions: uniq([
      "itsm.request:submit",
      "framework:read",
      "knowledge:read",
      "assessment:read",
      "assessment:manage",
      "assessment:confirm",
      "roadmap:read",
      "task:read",
      "task:create",
      "task:update",
      "task:assign",
      "evidence:read",
      "evidence:approve",
      "template:read",
      "report:read",
      "kpi:read",
      "advisor:use",
    ]),
  },
  control_owner: {
    key: "control_owner",
    name: { ar: "مالك الضابط", en: "Control Owner" },
    description: {
      ar: "يتابع حالة ضوابطه، وينشئ مهامها، ويقدم الأدلة.",
      en: "Maintains control status; creates tasks for their controls; submits evidence.",
    },
    privileged: false,
    permissions: uniq([
      "itsm.request:submit",
      "framework:read",
      "knowledge:read",
      "assessment:read",
      "roadmap:read",
      "task:read",
      "task:create",
      "task:update",
      "evidence:read",
      "evidence:submit",
      "template:read",
      "kpi:read",
      "advisor:use",
    ]),
  },
  task_executor: {
    key: "task_executor",
    name: { ar: "منفذ المهام", en: "Task Executor" },
    description: {
      ar: "ينفذ المهام المسندة إليه، ويرفع الأدلة، ويعلّق.",
      en: "Works on assigned tasks; uploads evidence; comments.",
    },
    privileged: false,
    permissions: uniq([
      "framework:read",
      "knowledge:read",
      "task:read",
      "task:execute",
      "evidence:read",
      "evidence:submit",
      "template:read",
      "advisor:use",
      "itsm.request:submit",
      "itsm.kb:read",
    ]),
  },
  reviewer: {
    key: "reviewer",
    name: { ar: "مراجع", en: "Reviewer" },
    description: {
      ar: "يعتمد الأدلة وإغلاق المهام أو يرفضها.",
      en: "Approves or rejects evidence and task completion.",
    },
    privileged: false,
    permissions: uniq(["itsm.request:submit", "framework:read", "task:read", "evidence:read", "evidence:approve", "template:read"]),
  },
  internal_auditor: {
    key: "internal_auditor",
    name: { ar: "مدقق داخلي", en: "Internal Auditor" },
    description: {
      ar: "اطلاع فقط على كامل المنشأة، مع اختبار الأدلة.",
      en: "Read-only across the tenant, plus evidence testing.",
    },
    privileged: false,
    permissions: uniq(["itsm.request:submit", ...READ_ALL, "evidence:test", "audit:export"]),
  },
  external_consultant: {
    key: "external_consultant",
    name: { ar: "مستشار خارجي", en: "External Consultant" },
    description: {
      ar: "يقيّم وينصح ويعد مسودات خرائط الطريق في أكثر من منشأة؛ الاعتماد فقط إن مُنح.",
      en: "Assesses, advises and drafts roadmaps across tenants; approves only if granted.",
    },
    privileged: false,
    permissions: uniq([
      "framework:read",
      "knowledge:read",
      "assessment:read",
      "assessment:manage",
      "assessment:confirm",
      "roadmap:read",
      "roadmap:manage",
      "task:read",
      "evidence:read",
      "template:read",
      "template:manage",
      "report:read",
      "inspection:run",
      "kpi:read",
      "advisor:use",
    ]),
  },
  service_desk_agent: {
    key: "service_desk_agent",
    name: { ar: "موظف مكتب الخدمة", en: "Service Desk Agent" },
    description: { ar: "الحوادث وطلبات الخدمة.", en: "Incidents and service requests." },
    privileged: false,
    permissions: uniq([
      "itsm.incident:read",
      "itsm.incident:manage",
      "itsm.request:submit",
      "itsm.request:manage",
      "itsm.cmdb:read",
      "itsm.kb:read",
      "itsm.kb:manage",
      "itsm.problem:read",
    ]),
  },
  change_manager: {
    key: "change_manager",
    name: { ar: "مدير التغيير", en: "Change Manager" },
    description: {
      ar: "إدارة عملية التغيير وجدولة اجتماعات مجلس التغيير.",
      en: "Runs the change process and schedules CAB meetings.",
    },
    privileged: false,
    permissions: uniq([
      "itsm.request:submit",
      "itsm.change:read",
      "itsm.change:manage",
      "itsm.cab:manage",
      "itsm.cmdb:read",
      "itsm.cmdb:manage",
      "itsm.incident:read",
      "itsm.problem:read",
      "itsm.kb:read",
    ]),
  },
  cab_member: {
    key: "cab_member",
    name: { ar: "عضو مجلس التغيير", en: "CAB Member" },
    description: { ar: "التصويت على التغييرات في مجلسه.", en: "Votes on changes in their CAB." },
    privileged: false,
    permissions: uniq(["itsm.request:submit", "itsm.change:read", "itsm.change:approve", "itsm.cmdb:read"]),
  },
  problem_manager: {
    key: "problem_manager",
    name: { ar: "مدير المشكلات", en: "Problem Manager" },
    description: {
      ar: "المشكلات وتحليل الأسباب الجذرية والأخطاء المعروفة.",
      en: "Problems, root-cause analysis, known errors.",
    },
    privileged: false,
    permissions: uniq([
      "itsm.request:submit",
      "itsm.problem:read",
      "itsm.problem:manage",
      "itsm.incident:read",
      "itsm.kb:read",
      "itsm.kb:manage",
      "itsm.cmdb:read",
    ]),
  },
  itsm_resolver: {
    key: "itsm_resolver",
    name: { ar: "مهندس معالجة", en: "Resolver Engineer" },
    description: {
      ar: "يعالج الحوادث وطلبات الخدمة المسندة إلى مجموعته، ويرفع طلبات التغيير، ويطّلع على المشكلات وقاعدة الإعدادات.",
      en: "Works incidents and requests assigned to their group; raises changes; reads problems and the CMDB.",
    },
    privileged: false,
    permissions: uniq([
      "itsm.incident:read",
      "itsm.incident:manage",
      "itsm.request:submit",
      "itsm.request:manage",
      "itsm.problem:read",
      "itsm.change:read",
      "itsm.change:manage",
      "itsm.cmdb:read",
      "itsm.kb:read",
    ]),
  },
};

/** Read-only permissions granted to a platform administrator holding an active break-glass grant. */
export const BREAK_GLASS_PERMISSIONS: Permission[] = READ_ALL;
