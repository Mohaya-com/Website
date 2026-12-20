/**
 * Demo data. Every organization and person here is fictional: Demo Bank and Sample Finance
 * are not real institutions, and the names are invented. Email domains use the reserved
 * .example top-level domain so nothing can be delivered.
 */
import type { LocalizedText, SystemRoleKey } from "@murshid/shared";

export const DEMO_DOMAIN = "demobank.example";
export const SECOND_DOMAIN = "sample-finance.example";
export const CONSULTANT_DOMAIN = "advisory.example";

export const SKILLS: Array<{ key: string; category: string; name: LocalizedText }> = [
  { key: "incident_management", category: "itsm", name: { ar: "إدارة الحوادث", en: "Incident management" } },
  { key: "problem_management", category: "itsm", name: { ar: "إدارة المشكلات", en: "Problem management" } },
  { key: "change_management", category: "itsm", name: { ar: "إدارة التغيير", en: "Change management" } },
  { key: "service_desk", category: "itsm", name: { ar: "مكتب الخدمة", en: "Service desk" } },
  { key: "networking", category: "infrastructure", name: { ar: "الشبكات", en: "Networking" } },
  { key: "windows_server", category: "infrastructure", name: { ar: "خوادم ويندوز", en: "Windows Server" } },
  { key: "linux", category: "infrastructure", name: { ar: "لينكس", en: "Linux" } },
  {
    key: "storage_backup",
    category: "infrastructure",
    name: { ar: "التخزين والنسخ الاحتياطي", en: "Storage and backup" },
  },
  {
    key: "virtualization",
    category: "infrastructure",
    name: { ar: "الحوسبة الافتراضية", en: "Virtualization" },
  },
  {
    key: "database_admin",
    category: "data",
    name: { ar: "إدارة قواعد البيانات", en: "Database administration" },
  },
  { key: "data_governance", category: "data", name: { ar: "حوكمة البيانات", en: "Data governance" } },
  { key: "data_quality", category: "data", name: { ar: "جودة البيانات", en: "Data quality" } },
  {
    key: "identity_access",
    category: "security",
    name: { ar: "إدارة الهويات والصلاحيات", en: "Identity and access management" },
  },
  {
    key: "security_monitoring",
    category: "security",
    name: { ar: "المراقبة الأمنية", en: "Security monitoring" },
  },
  {
    key: "vulnerability_management",
    category: "security",
    name: { ar: "إدارة الثغرات", en: "Vulnerability management" },
  },
  {
    key: "patch_management",
    category: "security",
    name: { ar: "إدارة التحديثات الأمنية", en: "Patch management" },
  },
  { key: "it_risk", category: "grc", name: { ar: "مخاطر تقنية المعلومات", en: "IT risk" } },
  {
    key: "regulatory_compliance",
    category: "grc",
    name: { ar: "الالتزام التنظيمي", en: "Regulatory compliance" },
  },
  { key: "it_audit", category: "grc", name: { ar: "تدقيق تقنية المعلومات", en: "IT audit" } },
  {
    key: "business_continuity",
    category: "grc",
    name: { ar: "استمرارية الأعمال", en: "Business continuity" },
  },
  {
    key: "core_banking",
    category: "applications",
    name: { ar: "النظام المصرفي الأساسي", en: "Core banking" },
  },
  { key: "payments", category: "applications", name: { ar: "أنظمة المدفوعات", en: "Payment systems" } },
  {
    key: "integration_api",
    category: "applications",
    name: { ar: "التكامل والواجهات البرمجية", en: "Integration and APIs" },
  },
  {
    key: "project_management",
    category: "delivery",
    name: { ar: "إدارة المشاريع", en: "Project management" },
  },
];

export interface DepartmentSeed {
  code: string;
  name: LocalizedText;
  parent?: string;
}

export const DEPARTMENTS: DepartmentSeed[] = [
  { code: "EXEC", name: { ar: "الإدارة التنفيذية", en: "Executive Office" } },
  { code: "IT", name: { ar: "تقنية المعلومات", en: "Information Technology" } },
  { code: "IT-GOV", name: { ar: "حوكمة تقنية المعلومات", en: "IT Governance" }, parent: "IT" },
  {
    code: "IT-INFRA",
    name: { ar: "البنية التحتية والعمليات", en: "Infrastructure and Operations" },
    parent: "IT",
  },
  { code: "IT-APPS", name: { ar: "التطبيقات", en: "Applications" }, parent: "IT" },
  { code: "IT-SD", name: { ar: "مكتب الخدمة", en: "Service Desk" }, parent: "IT" },
  { code: "CYBER", name: { ar: "الأمن السيبراني", en: "Cybersecurity" } },
  { code: "RISK", name: { ar: "إدارة المخاطر", en: "Risk Management" } },
  { code: "COMPL", name: { ar: "الالتزام", en: "Compliance" } },
  { code: "IA", name: { ar: "التدقيق الداخلي", en: "Internal Audit" } },
  { code: "DATA", name: { ar: "مكتب إدارة البيانات", en: "Data Management Office" } },
  { code: "PMO", name: { ar: "مكتب التحول", en: "Transformation Office" } },
];

export type GroupKindSeed = "team" | "assignment_group" | "cab" | "pmo" | "committee";

export const GROUPS: Array<{
  code: string;
  kind: GroupKindSeed;
  name: LocalizedText;
  description?: LocalizedText;
}> = [
  { code: "TEAM-GOV", kind: "team", name: { ar: "فريق حوكمة التقنية", en: "IT Governance team" } },
  { code: "TEAM-INFRA", kind: "team", name: { ar: "فريق البنية التحتية", en: "Infrastructure team" } },
  { code: "TEAM-APPS", kind: "team", name: { ar: "فريق التطبيقات", en: "Applications team" } },
  { code: "TEAM-DATA", kind: "team", name: { ar: "فريق البيانات", en: "Data team" } },
  {
    code: "AG-SD-L1",
    kind: "assignment_group",
    name: { ar: "مكتب الخدمة - المستوى الأول", en: "Service Desk L1" },
  },
  { code: "AG-NETWORK", kind: "assignment_group", name: { ar: "الشبكات", en: "Network" } },
  {
    code: "AG-SERVERS",
    kind: "assignment_group",
    name: { ar: "الخوادم والتخزين", en: "Servers and storage" },
  },
  { code: "AG-DBA", kind: "assignment_group", name: { ar: "قواعد البيانات", en: "Database administration" } },
  {
    code: "AG-CORE-BANKING",
    kind: "assignment_group",
    name: { ar: "النظام المصرفي الأساسي", en: "Core banking applications" },
  },
  {
    code: "AG-SECOPS",
    kind: "assignment_group",
    name: { ar: "العمليات الأمنية", en: "Security operations" },
  },
  { code: "CAB", kind: "cab", name: { ar: "مجلس استشارات التغيير", en: "Change Advisory Board" } },
  { code: "ECAB", kind: "cab", name: { ar: "مجلس التغيير الطارئ", en: "Emergency CAB" } },
  {
    code: "PMO-TRANSFORMATION",
    kind: "pmo",
    name: { ar: "مكتب إدارة برنامج التحول", en: "Transformation programme office" },
  },
  {
    code: "ITSC",
    kind: "committee",
    name: { ar: "اللجنة التوجيهية لتقنية المعلومات", en: "IT Steering Committee" },
  },
  { code: "DGC", kind: "committee", name: { ar: "مجلس حوكمة البيانات", en: "Data Governance Council" } },
];

export interface PersonSeed {
  /** Local part of the email address; also the stable key used for managers. */
  handle: string;
  name: string;
  title: LocalizedText;
  department: string;
  manager?: string;
  locale?: "ar" | "en";
  roles: Array<
    | SystemRoleKey
    | { role: SystemRoleKey; domain: string }
    | { role: SystemRoleKey; department: string }
    | { role: SystemRoleKey; group: string }
  >;
  groups?: Array<string | { code: string; lead: true }>;
  skills?: Record<string, 1 | 2 | 3 | 4 | 5>;
  certifications?: string[];
  capacity?: number;
}

/** Demo Bank staff: 40 people across IT, risk, compliance, internal audit and data. */
export const DEMO_BANK_PEOPLE: PersonSeed[] = [
  // Executive and governance
  {
    handle: "abdullah.alharbi",
    name: "عبدالله الحربي",
    title: { ar: "الرئيس التنفيذي للتقنية", en: "Chief Information Officer" },
    department: "IT",
    locale: "en",
    roles: ["cio"],
    groups: [{ code: "ITSC", lead: true }],
    certifications: ["COBIT"],
  },
  {
    handle: "noura.alshammari",
    name: "نورة الشمري",
    title: { ar: "رئيس إدارة المخاطر", en: "Chief Risk Officer" },
    department: "RISK",
    roles: ["cro_cco"],
    groups: ["ITSC"],
    certifications: ["CRISC"],
  },
  {
    handle: "khalid.aldosari",
    name: "خالد الدوسري",
    title: { ar: "رئيس الالتزام", en: "Chief Compliance Officer" },
    department: "COMPL",
    roles: ["cro_cco"],
    groups: ["ITSC"],
    skills: { regulatory_compliance: 5 },
  },
  {
    handle: "fahad.alqahtani",
    name: "فهد القحطاني",
    title: { ar: "مدير حوكمة تقنية المعلومات", en: "Head of IT Governance" },
    department: "IT-GOV",
    manager: "abdullah.alharbi",
    roles: ["tenant_admin", { role: "domain_owner", domain: "3.1" }, { role: "domain_owner", domain: "3.2" }],
    groups: [{ code: "TEAM-GOV", lead: true }, "ITSC"],
    skills: { it_risk: 4, regulatory_compliance: 4 },
    certifications: ["CISA", "COBIT"],
  },
  {
    handle: "reem.alzahrani",
    name: "ريم الزهراني",
    title: { ar: "مديرة مكتب التحول", en: "Head of Transformation Office" },
    department: "PMO",
    manager: "abdullah.alharbi",
    roles: ["pmo"],
    groups: [{ code: "PMO-TRANSFORMATION", lead: true }, "ITSC"],
    skills: { project_management: 5 },
    certifications: ["PMP"],
  },
  {
    handle: "majed.alomari",
    name: "ماجد العمري",
    title: { ar: "مدير برنامج", en: "Programme Manager" },
    department: "PMO",
    manager: "reem.alzahrani",
    roles: ["pmo"],
    groups: ["PMO-TRANSFORMATION"],
    skills: { project_management: 4 },
    certifications: ["PMP"],
  },
  {
    handle: "lama.alsubaie",
    name: "لمى السبيعي",
    title: { ar: "أخصائية حوكمة تقنية", en: "IT Governance Specialist" },
    department: "IT-GOV",
    manager: "fahad.alqahtani",
    roles: ["control_owner", "task_executor"],
    groups: ["TEAM-GOV", "PMO-TRANSFORMATION"],
    skills: { regulatory_compliance: 3, it_risk: 3 },
    certifications: ["COBIT"],
  },
  {
    handle: "turki.almutairi",
    name: "تركي المطيري",
    title: { ar: "أخصائي سياسات وإجراءات", en: "Policy Specialist" },
    department: "IT-GOV",
    manager: "fahad.alqahtani",
    roles: ["control_owner", "task_executor"],
    groups: ["TEAM-GOV"],
    skills: { regulatory_compliance: 3 },
  },

  // Infrastructure and operations
  {
    handle: "saad.alghamdi",
    name: "سعد الغامدي",
    title: { ar: "مدير البنية التحتية والعمليات", en: "Head of Infrastructure and Operations" },
    department: "IT-INFRA",
    manager: "abdullah.alharbi",
    roles: [{ role: "domain_owner", domain: "3.3" }, "control_owner", "cab_member"],
    groups: [{ code: "TEAM-INFRA", lead: true }, "CAB", "ECAB"],
    skills: { networking: 4, virtualization: 4, incident_management: 4 },
    certifications: ["ITIL4"],
  },
  {
    handle: "omar.alshehri",
    name: "عمر الشهري",
    title: { ar: "مدير التغيير", en: "Change Manager" },
    department: "IT-INFRA",
    manager: "saad.alghamdi",
    roles: ["change_manager", { role: "domain_owner", domain: "3.4" }],
    groups: [
      { code: "CAB", lead: true },
      { code: "ECAB", lead: true },
    ],
    skills: { change_management: 5 },
    certifications: ["ITIL4"],
  },
  {
    handle: "hind.alrashid",
    name: "هند الراشد",
    title: { ar: "مديرة المشكلات", en: "Problem Manager" },
    department: "IT-INFRA",
    manager: "saad.alghamdi",
    roles: ["problem_manager", "control_owner"],
    groups: ["TEAM-INFRA", "CAB"],
    skills: { problem_management: 5, incident_management: 4 },
    certifications: ["ITIL4"],
  },
  {
    handle: "yousef.alanazi",
    name: "يوسف العنزي",
    title: { ar: "مهندس شبكات أول", en: "Senior Network Engineer" },
    department: "IT-INFRA",
    manager: "saad.alghamdi",
    roles: ["task_executor", "control_owner", "itsm_resolver"],
    groups: ["TEAM-INFRA", { code: "AG-NETWORK", lead: true }],
    skills: { networking: 5 },
    certifications: ["CCNP"],
  },
  {
    handle: "bandar.alharthi",
    name: "بندر الحارثي",
    title: { ar: "مهندس شبكات", en: "Network Engineer" },
    department: "IT-INFRA",
    manager: "yousef.alanazi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-INFRA", "AG-NETWORK"],
    skills: { networking: 3, linux: 2 },
  },
  {
    handle: "nasser.albaqami",
    name: "ناصر البقمي",
    title: { ar: "مهندس خوادم أول", en: "Senior Systems Engineer" },
    department: "IT-INFRA",
    manager: "saad.alghamdi",
    roles: ["task_executor", "control_owner", "itsm_resolver"],
    groups: ["TEAM-INFRA", { code: "AG-SERVERS", lead: true }],
    skills: { windows_server: 5, virtualization: 4, patch_management: 4 },
  },
  {
    handle: "mohammed.alyami",
    name: "محمد اليامي",
    title: { ar: "مهندس أنظمة لينكس", en: "Linux Systems Engineer" },
    department: "IT-INFRA",
    manager: "nasser.albaqami",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-INFRA", "AG-SERVERS"],
    skills: { linux: 4, storage_backup: 3, patch_management: 3 },
  },
  {
    handle: "abeer.alsadoun",
    name: "عبير السعدون",
    title: { ar: "مهندسة تخزين ونسخ احتياطي", en: "Storage and Backup Engineer" },
    department: "IT-INFRA",
    manager: "nasser.albaqami",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-INFRA", "AG-SERVERS"],
    skills: { storage_backup: 4, business_continuity: 3 },
  },

  // Applications
  {
    handle: "sultan.alqurashi",
    name: "سلطان القرشي",
    title: { ar: "مدير التطبيقات", en: "Head of Applications" },
    department: "IT-APPS",
    manager: "abdullah.alharbi",
    roles: ["control_owner", "cab_member"],
    groups: [{ code: "TEAM-APPS", lead: true }, "CAB"],
    skills: { core_banking: 4, integration_api: 4 },
  },
  {
    handle: "faisal.alenezi",
    name: "فيصل العنيزي",
    title: { ar: "مطور أول - النظام المصرفي", en: "Senior Core Banking Developer" },
    department: "IT-APPS",
    manager: "sultan.alqurashi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-APPS", { code: "AG-CORE-BANKING", lead: true }],
    skills: { core_banking: 5, payments: 3 },
  },
  {
    handle: "dana.alhamad",
    name: "دانة الحمد",
    title: { ar: "محللة أنظمة المدفوعات", en: "Payments Systems Analyst" },
    department: "IT-APPS",
    manager: "sultan.alqurashi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-APPS", "AG-CORE-BANKING"],
    skills: { payments: 4, integration_api: 3 },
  },
  {
    handle: "rakan.aljuhani",
    name: "راكان الجهني",
    title: { ar: "مهندس تكامل", en: "Integration Engineer" },
    department: "IT-APPS",
    manager: "sultan.alqurashi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-APPS", "AG-CORE-BANKING"],
    skills: { integration_api: 4, linux: 2 },
  },

  // Service desk
  {
    handle: "mona.alhajri",
    name: "منى الهاجري",
    title: { ar: "مشرفة مكتب الخدمة", en: "Service Desk Supervisor" },
    department: "IT-SD",
    manager: "saad.alghamdi",
    roles: ["service_desk_agent", "control_owner"],
    groups: [{ code: "AG-SD-L1", lead: true }],
    skills: { service_desk: 5, incident_management: 4 },
    certifications: ["ITIL4"],
  },
  {
    handle: "ahmed.alfaifi",
    name: "أحمد الفيفي",
    title: { ar: "موظف مكتب الخدمة", en: "Service Desk Analyst" },
    department: "IT-SD",
    manager: "mona.alhajri",
    roles: ["service_desk_agent", "task_executor"],
    groups: ["AG-SD-L1"],
    skills: { service_desk: 3, incident_management: 2 },
  },
  {
    handle: "sara.alotaibi",
    name: "سارة العتيبي",
    title: { ar: "موظفة مكتب الخدمة", en: "Service Desk Analyst" },
    department: "IT-SD",
    manager: "mona.alhajri",
    roles: ["service_desk_agent", "task_executor"],
    groups: ["AG-SD-L1"],
    skills: { service_desk: 3, windows_server: 2 },
  },
  {
    handle: "hamad.alkhaldi",
    name: "حمد الخالدي",
    title: { ar: "موظف مكتب الخدمة", en: "Service Desk Analyst" },
    department: "IT-SD",
    manager: "mona.alhajri",
    roles: ["service_desk_agent", "task_executor"],
    groups: ["AG-SD-L1"],
    skills: { service_desk: 2 },
  },
  {
    handle: "joud.alshahrani",
    name: "جود الشهراني",
    title: { ar: "موظفة مكتب الخدمة", en: "Service Desk Analyst" },
    department: "IT-SD",
    manager: "mona.alhajri",
    roles: ["service_desk_agent", "task_executor"],
    groups: ["AG-SD-L1"],
    skills: { service_desk: 3, identity_access: 2 },
  },

  // Cybersecurity
  {
    handle: "ibrahim.alsulami",
    name: "إبراهيم السلمي",
    title: { ar: "مدير الأمن السيبراني", en: "Head of Cybersecurity" },
    department: "CYBER",
    roles: ["control_owner", "cab_member", "itsm_resolver"],
    groups: [{ code: "AG-SECOPS", lead: true }, "CAB", "ITSC"],
    skills: { security_monitoring: 4, vulnerability_management: 4, identity_access: 4 },
    certifications: ["CISSP", "CISM"],
  },
  {
    handle: "wael.albalawi",
    name: "وائل البلوي",
    title: { ar: "محلل عمليات أمنية", en: "Security Operations Analyst" },
    department: "CYBER",
    manager: "ibrahim.alsulami",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["AG-SECOPS"],
    skills: { security_monitoring: 4, vulnerability_management: 3 },
  },
  {
    handle: "shahad.almalki",
    name: "شهد المالكي",
    title: { ar: "أخصائية إدارة الهويات", en: "Identity and Access Specialist" },
    department: "CYBER",
    manager: "ibrahim.alsulami",
    roles: ["task_executor", "control_owner", "itsm_resolver"],
    groups: ["AG-SECOPS"],
    skills: { identity_access: 5 },
  },

  // Risk
  {
    handle: "tariq.alzahrani",
    name: "طارق الزهراني",
    title: { ar: "مدير مخاطر تقنية المعلومات", en: "IT Risk Manager" },
    department: "RISK",
    manager: "noura.alshammari",
    roles: ["reviewer", "control_owner"],
    groups: ["ITSC"],
    skills: { it_risk: 5, business_continuity: 3 },
    certifications: ["CRISC"],
  },
  {
    handle: "ghada.alsaeed",
    name: "غادة السعيد",
    title: { ar: "محللة مخاطر", en: "Risk Analyst" },
    department: "RISK",
    manager: "tariq.alzahrani",
    roles: ["reviewer", "task_executor"],
    skills: { it_risk: 3 },
  },

  // Compliance
  {
    handle: "areej.alqahtani",
    name: "أريج القحطاني",
    title: { ar: "مديرة الالتزام التنظيمي", en: "Regulatory Compliance Manager" },
    department: "COMPL",
    manager: "khalid.aldosari",
    roles: ["reviewer"],
    skills: { regulatory_compliance: 5 },
  },
  {
    handle: "mansour.alshehri",
    name: "منصور الشهري",
    title: { ar: "أخصائي التزام", en: "Compliance Specialist" },
    department: "COMPL",
    manager: "areej.alqahtani",
    roles: ["reviewer", "task_executor"],
    skills: { regulatory_compliance: 3 },
  },
  {
    handle: "rawan.almutlaq",
    name: "روان المطلق",
    title: { ar: "أخصائية التزام", en: "Compliance Specialist" },
    department: "COMPL",
    manager: "areej.alqahtani",
    roles: ["reviewer"],
    skills: { regulatory_compliance: 3, data_governance: 2 },
  },

  // Internal audit
  {
    handle: "hessa.aldawsari",
    name: "حصة الدوسري",
    title: { ar: "رئيسة التدقيق الداخلي", en: "Chief Internal Auditor" },
    department: "IA",
    roles: ["internal_auditor"],
    skills: { it_audit: 5 },
    certifications: ["CISA", "CIA"],
  },
  {
    handle: "salem.alhajji",
    name: "سالم الحجي",
    title: { ar: "مدقق تقنية معلومات", en: "IT Auditor" },
    department: "IA",
    manager: "hessa.aldawsari",
    roles: ["internal_auditor"],
    skills: { it_audit: 4 },
    certifications: ["CISA"],
  },
  {
    handle: "nada.alkhamis",
    name: "ندى الخميس",
    title: { ar: "مدققة تقنية معلومات", en: "IT Auditor" },
    department: "IA",
    manager: "hessa.aldawsari",
    roles: ["internal_auditor"],
    skills: { it_audit: 3 },
  },

  // Data management office
  {
    handle: "ziyad.alrashidi",
    name: "زياد الرشيدي",
    title: { ar: "مدير مكتب إدارة البيانات", en: "Chief Data Officer" },
    department: "DATA",
    manager: "abdullah.alharbi",
    roles: ["control_owner", "reviewer"],
    groups: [{ code: "DGC", lead: true }, { code: "TEAM-DATA", lead: true }, "ITSC"],
    skills: { data_governance: 5, data_quality: 4 },
    certifications: ["CDMP"],
  },
  {
    handle: "afnan.alsharif",
    name: "أفنان الشريف",
    title: { ar: "أخصائية حوكمة بيانات", en: "Data Governance Specialist" },
    department: "DATA",
    manager: "ziyad.alrashidi",
    roles: ["task_executor"],
    groups: ["DGC", "TEAM-DATA"],
    skills: { data_governance: 4, data_quality: 3 },
    certifications: ["CDMP"],
  },
  {
    handle: "majid.alsahli",
    name: "ماجد السهلي",
    title: { ar: "مسؤول قواعد البيانات", en: "Database Administrator" },
    department: "DATA",
    manager: "ziyad.alrashidi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-DATA", { code: "AG-DBA", lead: true }],
    skills: { database_admin: 5, linux: 3 },
  },
  {
    handle: "lujain.alomran",
    name: "لجين العمران",
    title: { ar: "محللة جودة بيانات", en: "Data Quality Analyst" },
    department: "DATA",
    manager: "ziyad.alrashidi",
    roles: ["task_executor", "itsm_resolver"],
    groups: ["TEAM-DATA", "AG-DBA", "DGC"],
    skills: { data_quality: 4, database_admin: 2 },
  },
];

/** An external consultant who works with both fictional tenants. */
export const CONSULTANT: PersonSeed = {
  handle: "layla.consultant",
  name: "ليلى الأنصاري",
  title: { ar: "مستشارة حوكمة وامتثال", en: "Governance and Compliance Consultant" },
  department: "IT-GOV",
  roles: ["external_consultant"],
  skills: { regulatory_compliance: 5, it_risk: 4, it_audit: 4 },
  certifications: ["CISA", "CRISC"],
};

/** A few people at the second fictional tenant, enough to show isolation and tenant switching. */
export const SECOND_TENANT_PEOPLE: PersonSeed[] = [
  {
    handle: "admin",
    name: "مازن الفرحان",
    title: { ar: "مسؤول المنشأة", en: "Tenant Administrator" },
    department: "IT",
    roles: ["tenant_admin"],
  },
  {
    handle: "cio",
    name: "هيفاء النمر",
    title: { ar: "الرئيس التنفيذي للتقنية", en: "Chief Information Officer" },
    department: "IT",
    locale: "en",
    roles: ["cio"],
  },
  {
    handle: "auditor",
    name: "بدر الصقري",
    title: { ar: "مدقق داخلي", en: "Internal Auditor" },
    department: "IA",
    roles: ["internal_auditor"],
  },
];

export const SECOND_TENANT_DEPARTMENTS: DepartmentSeed[] = [
  { code: "IT", name: { ar: "تقنية المعلومات", en: "Information Technology" } },
  { code: "IA", name: { ar: "التدقيق الداخلي", en: "Internal Audit" } },
  { code: "IT-GOV", name: { ar: "حوكمة تقنية المعلومات", en: "IT Governance" }, parent: "IT" },
];

export const PLATFORM_ADMIN = { email: "platform.admin@murshid.example", name: "Platform Administrator" };
