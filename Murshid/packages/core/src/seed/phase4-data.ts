import type { ApprovalStep, CatalogField, CiClass, CiRelationType, CRITICALITIES, INCIDENT_CATEGORIES, ResolutionCode } from "@murshid/shared";

type Criticality = (typeof CRITICALITIES)[number];
type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

/**
 * Phase 4 demo content for Demo Bank: the configuration items, the kinds of incidents the service
 * desk sees, the catalog, and the patch advisories. Everything is invented. Vendors are named by
 * what they supply ("database vendor"), and advisories use the vendor's own reference format
 * rather than CVE numbers, so nothing here can be mistaken for a real vulnerability record.
 */

const lt = (ar: string, en: string) => ({ ar, en });

// ─── Configuration items ──────────────────────────────────────────────────────────────────────

export interface CiSeed {
  name: string;
  ciClass: CiClass;
  criticality?: Criticality;
  environment?: "production" | "dr" | "test" | "development";
  /** Owner's handle; none for the CMDB health "no owner" list. */
  owner?: string;
  group?: string;
  securityRelevant?: boolean;
  attributes?: Record<string, string>;
  description?: string;
}

export const BUSINESS_SERVICES: CiSeed[] = [
  { name: "الخدمات المصرفية الأساسية", ciClass: "business_service", criticality: "critical", owner: "sultan.alqurashi", description: "الحسابات والودائع والتمويل في الفروع والقنوات." },
  { name: "الخدمات المصرفية عبر الإنترنت", ciClass: "business_service", criticality: "critical", owner: "sultan.alqurashi", description: "بوابة العملاء الأفراد والشركات." },
  { name: "تطبيق الجوال المصرفي", ciClass: "business_service", criticality: "critical", owner: "sultan.alqurashi" },
  { name: "المدفوعات بالبطاقات", ciClass: "business_service", criticality: "critical", owner: "faisal.alenezi", description: "تفويض عمليات البطاقات في نقاط البيع والصرّافات." },
  { name: "المدفوعات الفورية", ciClass: "business_service", criticality: "critical", owner: "faisal.alenezi" },
  { name: "الخزينة", ciClass: "business_service", criticality: "high", owner: "sultan.alqurashi" },
  { name: "شبكة الفروع والصرّافات", ciClass: "business_service", criticality: "high", owner: "yousef.alanazi" },
  { name: "البريد والتعاون", ciClass: "business_service", criticality: "medium", owner: "nasser.albaqami" },
  { name: "الموارد البشرية والرواتب", ciClass: "business_service", criticality: "medium", owner: "sultan.alqurashi" },
  { name: "التقارير التنظيمية ومستودع البيانات", ciClass: "business_service", criticality: "high", owner: "majid.alsahli" },
];

const app = (name: string, criticality: Criticality, owner: string, group: string, description: string, securityRelevant = false): CiSeed => ({
  name,
  ciClass: "application",
  criticality,
  owner,
  group,
  description,
  securityRelevant,
});

export const APPLICATIONS: CiSeed[] = [
  app("CBS Core", "critical", "faisal.alenezi", "AG-CORE-BANKING", "Core banking ledger and product engine."),
  app("IB Web", "critical", "faisal.alenezi", "AG-CORE-BANKING", "Internet banking front end."),
  app("Channels API", "critical", "faisal.alenezi", "AG-CORE-BANKING", "API layer shared by internet and mobile banking."),
  app("Card Switch", "critical", "faisal.alenezi", "AG-CORE-BANKING", "Card authorisation switch."),
  app("Instant Payments Gateway", "critical", "faisal.alenezi", "AG-CORE-BANKING", "Connection to the national instant payments scheme."),
  app("Payments Messaging Gateway", "critical", "faisal.alenezi", "AG-CORE-BANKING", "Interbank payment messages.", true),
  app("Treasury Suite", "high", "faisal.alenezi", "AG-CORE-BANKING", "Dealing, positions and settlement."),
  app("Integration Bus", "high", "faisal.alenezi", "AG-CORE-BANKING", "Message routing between core and channel systems."),
  app("Identity and Access Platform", "critical", "ibrahim.alsulami", "AG-SECOPS", "Single sign-on, joiner-mover-leaver and access reviews.", true),
  app("Privileged Access Vault", "critical", "ibrahim.alsulami", "AG-SECOPS", "Checks out privileged credentials and records sessions.", true),
  app("Mail Platform", "medium", "nasser.albaqami", "AG-SERVERS", "Mail, calendars and distribution lists."),
  app("HR and Payroll", "medium", "faisal.alenezi", "AG-CORE-BANKING", "HR records and the monthly payroll run."),
  app("DWH ETL", "high", "majid.alsahli", "AG-DBA", "Nightly loads into the data warehouse."),
  app("Regulatory Reporting", "high", "majid.alsahli", "AG-DBA", "Prudential and statistical returns."),
  app("SIEM", "high", "ibrahim.alsulami", "AG-SECOPS", "Security event collection and correlation.", true),
];

const server = (name: string, os: string, ip: string, extra: Partial<CiSeed> = {}): CiSeed => ({
  name,
  ciClass: "server",
  criticality: "high",
  owner: "nasser.albaqami",
  group: "AG-SERVERS",
  attributes: { os, ip },
  ...extra,
});

export const SERVERS: CiSeed[] = [
  ...[1, 2, 3, 4].map((n) => server(`srv-cbs-0${n}`, "RHEL 9", `10.10.1.${10 + n}`, { criticality: "critical" })),
  ...[1, 2].map((n) => server(`srv-cbs-dr-0${n}`, "RHEL 9", `10.20.1.${10 + n}`, { environment: "dr", criticality: "critical" })),
  ...[1, 2, 3].map((n) => server(`srv-ib-0${n}`, "RHEL 9", `10.10.2.${10 + n}`, { criticality: "critical", securityRelevant: n === 1 })),
  ...[1, 2].map((n) => server(`srv-api-0${n}`, "RHEL 9", `10.10.2.${30 + n}`, { criticality: "critical" })),
  ...[1, 2].map((n) => server(`srv-card-0${n}`, "RHEL 8", `10.10.3.${10 + n}`, { criticality: "critical", securityRelevant: true })),
  ...[1, 2].map((n) => server(`srv-ips-0${n}`, "RHEL 9", `10.10.3.${30 + n}`, { criticality: "critical" })),
  ...[1, 2].map((n) => server(`srv-msg-0${n}`, "RHEL 8", `10.10.3.${50 + n}`, { criticality: "critical", securityRelevant: true })),
  server("srv-trs-01", "Windows Server 2022", "10.10.4.11"),
  ...[1, 2].map((n) => server(`srv-esb-0${n}`, "RHEL 9", `10.10.4.${30 + n}`)),
  ...[1, 2].map((n) => server(`srv-iam-0${n}`, "RHEL 9", `10.10.5.${10 + n}`, { criticality: "critical", securityRelevant: true })),
  server("srv-pam-01", "RHEL 9", "10.10.5.21", { criticality: "critical", securityRelevant: true }),
  ...[1, 2].map((n) => server(`srv-ad-0${n}`, "Windows Server 2022", `10.10.5.${30 + n}`, { criticality: "critical", securityRelevant: true })),
  ...[1, 2].map((n) => server(`srv-mail-0${n}`, "Windows Server 2022", `10.10.6.${10 + n}`, { criticality: "medium" })),
  server("srv-hr-01", "Windows Server 2019", "10.10.6.31", { criticality: "medium" }),
  ...[1, 2].map((n) => server(`srv-etl-0${n}`, "RHEL 8", `10.10.7.${10 + n}`)),
  server("srv-reg-01", "Windows Server 2019", "10.10.7.21"),
  ...[1, 2].map((n) => server(`srv-siem-0${n}`, "RHEL 9", `10.10.8.${10 + n}`, { securityRelevant: true })),
  server("srv-bkp-01", "RHEL 9", "10.10.9.11"),
  server("srv-mon-01", "RHEL 9", "10.10.9.21", { criticality: "medium" }),
  server("srv-file-01", "Windows Server 2019", "10.10.9.31", { criticality: "medium" }),
  server("srv-print-01", "Windows Server 2016", "10.10.9.41", { criticality: "low", owner: undefined }),
  server("srv-test-cbs-01", "RHEL 9", "10.30.1.11", { environment: "test", criticality: "low" }),
  server("srv-test-ib-01", "RHEL 9", "10.30.2.11", { environment: "test", criticality: "low" }),
  server("srv-dev-01", "RHEL 9", "10.40.1.11", { environment: "development", criticality: "low", owner: undefined }),
];

const database = (name: string, engine: string, extra: Partial<CiSeed> = {}): CiSeed => ({
  name,
  ciClass: "database",
  criticality: "critical",
  owner: "majid.alsahli",
  group: "AG-DBA",
  attributes: { version: engine },
  ...extra,
});

export const DATABASES: CiSeed[] = [
  database("db-cbs-01", "RDBMS 19c"),
  database("db-cbs-dr-01", "RDBMS 19c", { environment: "dr" }),
  database("db-ib-01", "RDBMS 19c"),
  database("db-card-01", "RDBMS 19c", { securityRelevant: true }),
  database("db-ips-01", "PostgreSQL 16"),
  database("db-trs-01", "SQL engine 2022", { criticality: "high" }),
  database("db-iam-01", "PostgreSQL 16", { securityRelevant: true }),
  database("db-hr-01", "SQL engine 2019", { criticality: "medium" }),
  database("db-dwh-01", "Columnar DW 7", { criticality: "high" }),
  database("db-esb-01", "PostgreSQL 15", { criticality: "high" }),
];

const device = (name: string, ciClass: CiClass, criticality: Criticality, extra: Partial<CiSeed> = {}): CiSeed => ({
  name,
  ciClass,
  criticality,
  owner: ciClass === "security_device" ? "ibrahim.alsulami" : "yousef.alanazi",
  group: ciClass === "security_device" ? "AG-SECOPS" : "AG-NETWORK",
  ...extra,
});

export const NETWORK: CiSeed[] = [
  device("core-sw-01", "network_device", "critical", { attributes: { ip: "10.0.0.2" } }),
  device("core-sw-02", "network_device", "critical", { attributes: { ip: "10.0.0.3" } }),
  device("dc-rtr-01", "network_device", "critical", { attributes: { ip: "10.0.0.10" } }),
  device("dc-rtr-02", "network_device", "critical", { attributes: { ip: "10.0.0.11" } }),
  device("wan-rtr-01", "network_device", "high", { attributes: { ip: "10.0.1.1" } }),
  device("wan-rtr-02", "network_device", "high", { attributes: { ip: "10.0.1.2" } }),
  device("lb-01", "network_device", "critical", { attributes: { ip: "10.0.2.1" } }),
  device("lb-02", "network_device", "critical", { attributes: { ip: "10.0.2.2" } }),
  device("br-rtr-pool", "network_device", "high", { description: "جميع موجّهات الفروع (تُدار كمجموعة)." }),
  device("vpn-gw-01", "network_device", "high", { securityRelevant: true, attributes: { ip: "10.0.3.1" } }),
  device("fw-ext-01", "security_device", "critical", { securityRelevant: true }),
  device("fw-ext-02", "security_device", "critical", { securityRelevant: true }),
  device("fw-int-01", "security_device", "critical", { securityRelevant: true }),
  device("waf-01", "security_device", "critical", { securityRelevant: true }),
  device("hsm-01", "security_device", "critical", { securityRelevant: true, description: "وحدة أمن العتاد لمفاتيح البطاقات." }),
  device("hsm-02", "security_device", "critical", { securityRelevant: true }),
];

export const STORAGE_AND_OTHER: CiSeed[] = [
  { name: "san-01", ciClass: "storage", criticality: "critical", owner: "nasser.albaqami", group: "AG-SERVERS" },
  { name: "san-02", ciClass: "storage", criticality: "critical", owner: "nasser.albaqami", group: "AG-SERVERS", environment: "dr" },
  { name: "bkp-lib-01", ciClass: "storage", criticality: "high", owner: "nasser.albaqami", group: "AG-SERVERS" },
  { name: "nas-01", ciClass: "storage", criticality: "medium", group: "AG-SERVERS" },
  { name: "cloud-sms-gateway", ciClass: "cloud_service", criticality: "high", owner: "faisal.alenezi", group: "AG-CORE-BANKING", description: "رسائل التحقق لمرة واحدة (مزوّد خارجي)." },
  { name: "cloud-mail-filter", ciClass: "cloud_service", criticality: "medium", owner: "ibrahim.alsulami", group: "AG-SECOPS", securityRelevant: true },
  { name: "cloud-cdn", ciClass: "cloud_service", criticality: "high", owner: "yousef.alanazi", group: "AG-NETWORK" },
  { name: "atm-fleet", ciClass: "end_user_device", criticality: "high", owner: "yousef.alanazi", group: "AG-NETWORK", description: "صرّافات الفروع والمواقع الخارجية." },
  { name: "branch-pc-pool", ciClass: "end_user_device", criticality: "medium", group: "AG-SD-L1" },
  { name: "hq-laptop-pool", ciClass: "end_user_device", criticality: "low", owner: "mona.alhajri", group: "AG-SD-L1" },
];

export const ALL_CIS: CiSeed[] = [...BUSINESS_SERVICES, ...APPLICATIONS, ...SERVERS, ...DATABASES, ...NETWORK, ...STORAGE_AND_OTHER];

/** [from, to, type]: "from depends on / runs on / connects to / is part of to". */
export const CI_LINKS: Array<[string, string, CiRelationType]> = [
  // Services → applications
  ["الخدمات المصرفية الأساسية", "CBS Core", "depends_on"],
  ["الخدمات المصرفية الأساسية", "Integration Bus", "depends_on"],
  ["الخدمات المصرفية عبر الإنترنت", "IB Web", "depends_on"],
  ["الخدمات المصرفية عبر الإنترنت", "Channels API", "depends_on"],
  ["الخدمات المصرفية عبر الإنترنت", "cloud-sms-gateway", "depends_on"],
  ["تطبيق الجوال المصرفي", "Channels API", "depends_on"],
  ["تطبيق الجوال المصرفي", "cloud-sms-gateway", "depends_on"],
  ["المدفوعات بالبطاقات", "Card Switch", "depends_on"],
  ["المدفوعات الفورية", "Instant Payments Gateway", "depends_on"],
  ["المدفوعات الفورية", "Payments Messaging Gateway", "depends_on"],
  ["الخزينة", "Treasury Suite", "depends_on"],
  ["شبكة الفروع والصرّافات", "br-rtr-pool", "depends_on"],
  ["شبكة الفروع والصرّافات", "atm-fleet", "depends_on"],
  ["شبكة الفروع والصرّافات", "branch-pc-pool", "depends_on"],
  ["البريد والتعاون", "Mail Platform", "depends_on"],
  ["البريد والتعاون", "cloud-mail-filter", "depends_on"],
  ["الموارد البشرية والرواتب", "HR and Payroll", "depends_on"],
  ["التقارير التنظيمية ومستودع البيانات", "DWH ETL", "depends_on"],
  ["التقارير التنظيمية ومستودع البيانات", "Regulatory Reporting", "depends_on"],
  // Applications → applications
  ["IB Web", "Channels API", "depends_on"],
  ["Channels API", "CBS Core", "depends_on"],
  ["Channels API", "Identity and Access Platform", "depends_on"],
  ["Card Switch", "CBS Core", "depends_on"],
  ["Instant Payments Gateway", "CBS Core", "depends_on"],
  ["Payments Messaging Gateway", "Integration Bus", "depends_on"],
  ["Treasury Suite", "Integration Bus", "depends_on"],
  ["Integration Bus", "CBS Core", "depends_on"],
  ["Regulatory Reporting", "DWH ETL", "depends_on"],
  ["DWH ETL", "CBS Core", "depends_on"],
  ["HR and Payroll", "Identity and Access Platform", "depends_on"],
  ["Mail Platform", "Identity and Access Platform", "depends_on"],
  // Applications → servers and databases
  ...(["srv-cbs-01", "srv-cbs-02", "srv-cbs-03", "srv-cbs-04"].map((s) => ["CBS Core", s, "runs_on"]) as Array<[string, string, CiRelationType]>),
  ["CBS Core", "db-cbs-01", "depends_on"],
  ["IB Web", "srv-ib-01", "runs_on"],
  ["IB Web", "srv-ib-02", "runs_on"],
  ["IB Web", "srv-ib-03", "runs_on"],
  ["IB Web", "db-ib-01", "depends_on"],
  ["Channels API", "srv-api-01", "runs_on"],
  ["Channels API", "srv-api-02", "runs_on"],
  ["Card Switch", "srv-card-01", "runs_on"],
  ["Card Switch", "srv-card-02", "runs_on"],
  ["Card Switch", "db-card-01", "depends_on"],
  ["Card Switch", "hsm-01", "depends_on"],
  ["Card Switch", "hsm-02", "depends_on"],
  ["Instant Payments Gateway", "srv-ips-01", "runs_on"],
  ["Instant Payments Gateway", "srv-ips-02", "runs_on"],
  ["Instant Payments Gateway", "db-ips-01", "depends_on"],
  ["Payments Messaging Gateway", "srv-msg-01", "runs_on"],
  ["Payments Messaging Gateway", "srv-msg-02", "runs_on"],
  ["Treasury Suite", "srv-trs-01", "runs_on"],
  ["Treasury Suite", "db-trs-01", "depends_on"],
  ["Integration Bus", "srv-esb-01", "runs_on"],
  ["Integration Bus", "srv-esb-02", "runs_on"],
  ["Integration Bus", "db-esb-01", "depends_on"],
  ["Identity and Access Platform", "srv-iam-01", "runs_on"],
  ["Identity and Access Platform", "srv-iam-02", "runs_on"],
  ["Identity and Access Platform", "db-iam-01", "depends_on"],
  ["Identity and Access Platform", "srv-ad-01", "depends_on"],
  ["Identity and Access Platform", "srv-ad-02", "depends_on"],
  ["Privileged Access Vault", "srv-pam-01", "runs_on"],
  ["Mail Platform", "srv-mail-01", "runs_on"],
  ["Mail Platform", "srv-mail-02", "runs_on"],
  ["HR and Payroll", "srv-hr-01", "runs_on"],
  ["HR and Payroll", "db-hr-01", "depends_on"],
  ["DWH ETL", "srv-etl-01", "runs_on"],
  ["DWH ETL", "srv-etl-02", "runs_on"],
  ["DWH ETL", "db-dwh-01", "depends_on"],
  ["Regulatory Reporting", "srv-reg-01", "runs_on"],
  ["SIEM", "srv-siem-01", "runs_on"],
  ["SIEM", "srv-siem-02", "runs_on"],
  // Databases → storage
  ...(["db-cbs-01", "db-ib-01", "db-card-01", "db-ips-01", "db-trs-01", "db-iam-01", "db-hr-01", "db-dwh-01", "db-esb-01"].map((d) => [d, "san-01", "depends_on"]) as Array<[string, string, CiRelationType]>),
  ["db-cbs-dr-01", "san-02", "depends_on"],
  ["db-cbs-01", "db-cbs-dr-01", "connects_to"],
  // Front door and network
  ["IB Web", "waf-01", "depends_on"],
  ["IB Web", "cloud-cdn", "depends_on"],
  ["waf-01", "lb-01", "depends_on"],
  ["lb-01", "fw-ext-01", "depends_on"],
  ["lb-02", "fw-ext-02", "depends_on"],
  ["lb-01", "lb-02", "connects_to"],
  ["lb-02", "lb-01", "connects_to"],
  ["fw-ext-01", "dc-rtr-01", "depends_on"],
  ["fw-ext-02", "dc-rtr-02", "depends_on"],
  ["fw-int-01", "core-sw-01", "depends_on"],
  ["core-sw-01", "core-sw-02", "connects_to"],
  ["core-sw-02", "core-sw-01", "connects_to"],
  ["br-rtr-pool", "wan-rtr-01", "connects_to"],
  ["br-rtr-pool", "wan-rtr-02", "connects_to"],
  ["atm-fleet", "br-rtr-pool", "depends_on"],
  ["vpn-gw-01", "fw-ext-01", "depends_on"],
  ["srv-cbs-dr-01", "srv-cbs-01", "connects_to"],
  ["srv-cbs-dr-02", "srv-cbs-02", "connects_to"],
];

// ─── Incidents ────────────────────────────────────────────────────────────────────────────────

export interface IncidentTemplate {
  key: string;
  title: string;
  description: string;
  category: IncidentCategory;
  impact: 1 | 2 | 3;
  urgency: 1 | 2 | 3;
  channel: "portal" | "phone" | "email" | "monitoring" | "walk_in";
  group: string;
  service?: string;
  cis: string[];
  resolution: { code: ResolutionCode; notes: string };
  /** Relative frequency. */
  weight: number;
  /** A problem this kind of incident recurs under. */
  problem?: string;
}

export const INCIDENT_TEMPLATES: IncidentTemplate[] = [
  { key: "pwd", title: "قفل حساب المستخدم بعد محاولات دخول خاطئة", description: "الموظف لا يستطيع الدخول إلى جهازه بعد تغيير كلمة المرور.", category: "access", impact: 3, urgency: 2, channel: "phone", group: "AG-SD-L1", cis: [], resolution: { code: "user_error", notes: "فُكّ القفل وأُرشد الموظف إلى تحديث كلمة المرور في الجوال." }, weight: 14 },
  { key: "printer", title: "طابعة الطابق لا تطبع", description: "المهام عالقة في قائمة الانتظار.", category: "hardware", impact: 3, urgency: 3, channel: "portal", group: "AG-SD-L1", cis: ["srv-print-01"], resolution: { code: "fixed", notes: "أُعيد تشغيل خدمة الطباعة ونُظّفت قائمة الانتظار." }, weight: 9 },
  { key: "laptop", title: "الجهاز المحمول بطيء جدًا عند الإقلاع", description: "يستغرق الإقلاع أكثر من عشر دقائق.", category: "hardware", impact: 3, urgency: 3, channel: "walk_in", group: "AG-SD-L1", cis: ["hq-laptop-pool"], resolution: { code: "fixed", notes: "استُبدل القرص بقرص حالة صلبة وأُعيد تثبيت الصورة القياسية." }, weight: 6 },
  { key: "outlook", title: "البريد لا يتزامن على الجوال", description: "لا تصل الرسائل الجديدة إلى تطبيق البريد في الجوال منذ الصباح.", category: "application", impact: 2, urgency: 2, channel: "portal", group: "AG-SD-L1", service: "البريد والتعاون", cis: ["Mail Platform"], resolution: { code: "fixed", notes: "أُعيد تسجيل الجهاز في بوابة إدارة الأجهزة." }, weight: 6 },
  { key: "shared", title: "تعذّر الوصول إلى مجلد مشترك للإدارة", description: "رسالة رفض الوصول عند فتح مجلد الإدارة.", category: "access", impact: 3, urgency: 2, channel: "portal", group: "AG-SD-L1", cis: ["srv-file-01"], resolution: { code: "fixed", notes: "أُضيف المستخدم إلى مجموعة الصلاحيات الصحيحة بعد موافقة مالك المجلد." }, weight: 5 },
  { key: "vpn", title: "انقطاع اتصال الشبكة الافتراضية كل ساعة تقريبًا", description: "ينقطع الاتصال عن بعد ويعود بعد دقائق، عند أكثر من موظف.", category: "network", impact: 2, urgency: 2, channel: "portal", group: "AG-NETWORK", cis: ["vpn-gw-01"], resolution: { code: "workaround", notes: "تحويل المستخدمين إلى البوابة الاحتياطية حتى معالجة السبب." }, weight: 5, problem: "vpn" },
  { key: "ib-slow", title: "بطء شديد في تسجيل الدخول إلى الخدمات المصرفية عبر الإنترنت", description: "يتجاوز زمن الدخول ٢٠ ثانية بحسب المراقبة وشكاوى العملاء.", category: "application", impact: 2, urgency: 1, channel: "monitoring", group: "AG-CORE-BANKING", service: "الخدمات المصرفية عبر الإنترنت", cis: ["IB Web", "srv-ib-01"], resolution: { code: "fixed", notes: "أُعيد تشغيل مجمّع الاتصالات بقاعدة البيانات وعاد الزمن إلى طبيعته." }, weight: 4, problem: "ib-pool" },
  { key: "otp", title: "تأخر وصول رسائل رمز التحقق للعملاء", description: "تصل الرسائل بعد انتهاء صلاحية الرمز عند بعض المشغّلين.", category: "service", impact: 2, urgency: 1, channel: "monitoring", group: "AG-CORE-BANKING", service: "تطبيق الجوال المصرفي", cis: ["cloud-sms-gateway"], resolution: { code: "fixed", notes: "حُوّلت الرسائل إلى المسار الاحتياطي لدى المزوّد." }, weight: 3, problem: "otp" },
  { key: "card-decline", title: "رفض عمليات بطاقات صحيحة في بعض نقاط البيع", description: "ارتفاع نسبة الرفض برمز خطأ اتصال لدى مجموعة من التجار.", category: "service", impact: 2, urgency: 1, channel: "monitoring", group: "AG-CORE-BANKING", service: "المدفوعات بالبطاقات", cis: ["Card Switch", "srv-card-01"], resolution: { code: "fixed", notes: "أُعيد ربط جلسة المحوّل بشبكة البطاقات." }, weight: 3, problem: "card" },
  { key: "atm", title: "صرّاف خارج الخدمة في أحد الفروع", description: "الصرّاف يعرض رسالة خارج الخدمة منذ الصباح.", category: "hardware", impact: 2, urgency: 2, channel: "phone", group: "AG-NETWORK", service: "شبكة الفروع والصرّافات", cis: ["atm-fleet"], resolution: { code: "fixed", notes: "استُبدلت وحدة صرف النقد بالتنسيق مع مزوّد الصيانة." }, weight: 6 },
  { key: "branch-link", title: "انقطاع الاتصال في أحد الفروع", description: "الفرع لا يصل إلى الأنظمة المركزية.", category: "network", impact: 2, urgency: 2, channel: "phone", group: "AG-NETWORK", service: "شبكة الفروع والصرّافات", cis: ["br-rtr-pool", "wan-rtr-01"], resolution: { code: "fixed", notes: "حوّل مزوّد الاتصالات الفرع إلى الخط الاحتياطي ثم أصلح الألياف." }, weight: 4 },
  { key: "etl", title: "فشل التحميل الليلي إلى مستودع البيانات", description: "توقفت مهمة التحميل عند خطوة الحسابات.", category: "database", impact: 2, urgency: 2, channel: "monitoring", group: "AG-DBA", service: "التقارير التنظيمية ومستودع البيانات", cis: ["DWH ETL", "db-dwh-01"], resolution: { code: "fixed", notes: "وُسّعت مساحة الجدول المؤقت وأُعيد تشغيل المهمة." }, weight: 4, problem: "etl" },
  { key: "db-space", title: "تنبيه امتلاء مساحة قاعدة بيانات", description: "تجاوزت المساحة المستخدمة ٩٠٪.", category: "database", impact: 2, urgency: 2, channel: "monitoring", group: "AG-DBA", cis: ["db-hr-01"], resolution: { code: "fixed", notes: "أُرشفت السجلات القديمة وأُضيفت مساحة." }, weight: 3 },
  { key: "disk", title: "امتلاء قرص السجلات في خادم تطبيقات", description: "تنبيه من المراقبة: المساحة المتبقية أقل من ٥٪.", category: "software", impact: 3, urgency: 2, channel: "monitoring", group: "AG-SERVERS", cis: ["srv-esb-01"], resolution: { code: "fixed", notes: "ضُغطت السجلات القديمة وضُبط تدويرها." }, weight: 5 },
  { key: "cert", title: "انتهاء شهادة داخلية لخدمة تكامل", description: "فشل الاتصال بين نظامين بسبب شهادة منتهية.", category: "software", impact: 2, urgency: 2, channel: "monitoring", group: "AG-SERVERS", cis: ["Integration Bus", "srv-esb-02"], resolution: { code: "fixed", notes: "جُدّدت الشهادة وأُضيفت إلى قائمة متابعة الانتهاء." }, weight: 2, problem: "cert" },
  { key: "phish", title: "بلاغ عن رسالة تصيّد احتيالي", description: "وصلت رسالة تنتحل صفة إدارة الموارد البشرية وتطلب تحديث البيانات.", category: "security", impact: 3, urgency: 2, channel: "email", group: "AG-SECOPS", cis: ["cloud-mail-filter"], resolution: { code: "fixed", notes: "حُذفت الرسالة من جميع الصناديق وحُجب المرسل." }, weight: 5 },
  { key: "malware", title: "تنبيه برنامج ضار على جهاز موظف", description: "رصدت أداة حماية الأجهزة ملفًا مشبوهًا.", category: "security", impact: 2, urgency: 2, channel: "monitoring", group: "AG-SECOPS", cis: ["hq-laptop-pool"], resolution: { code: "fixed", notes: "عُزل الجهاز وأُعيد تثبيته، ولم يثبت انتشار." }, weight: 2 },
  { key: "payroll", title: "خطأ في تصدير ملف الرواتب", description: "ملف التحويلات الشهري يرفضه البنك المراسل بسبب التنسيق.", category: "application", impact: 2, urgency: 1, channel: "portal", group: "AG-CORE-BANKING", service: "الموارد البشرية والرواتب", cis: ["HR and Payroll"], resolution: { code: "fixed", notes: "صُحّح قالب التصدير وأُعيد إنشاء الملف." }, weight: 1 },
  { key: "treasury", title: "تعذّر تحديث أسعار الصرف في نظام الخزينة", description: "الأسعار لم تتحدث منذ الساعة التاسعة.", category: "application", impact: 2, urgency: 1, channel: "phone", group: "AG-CORE-BANKING", service: "الخزينة", cis: ["Treasury Suite"], resolution: { code: "fixed", notes: "أُعيد تشغيل موصل مزوّد الأسعار." }, weight: 2 },
  { key: "teller", title: "شاشة الصرّاف البشري لا تعرض رصيد العميل", description: "خطأ مهلة عند استعلام الرصيد في فرع.", category: "application", impact: 3, urgency: 2, channel: "phone", group: "AG-CORE-BANKING", service: "الخدمات المصرفية الأساسية", cis: ["CBS Core"], resolution: { code: "no_fault_found", notes: "لم يتكرر الخطأ بعد إعادة تشغيل التطبيق على الجهاز." }, weight: 4 },
  { key: "software", title: "طلب تثبيت عاجل لبرنامج على جهاز", description: "البرنامج مطلوب لاجتماع اليوم.", category: "software", impact: 3, urgency: 3, channel: "portal", group: "AG-SD-L1", cis: [], resolution: { code: "duplicate", notes: "يُعالج عبر طلب الخدمة المفتوح لنفس الموظف." }, weight: 3 },
];

/** Problems behind recurring incidents. */
export const PROBLEM_SEEDS: Record<string, { title: string; description: string; group: string; workaround?: string; rootCause?: string; target: "investigating" | "known_error" | "resolved" | "closed" }> = {
  vpn: {
    title: "انقطاعات متكررة في اتصال الشبكة الافتراضية",
    description: "انقطاعات كل ساعة تقريبًا لدى مستخدمي العمل عن بعد.",
    group: "AG-NETWORK",
    workaround: "التحويل إلى البوابة الاحتياطية vpn2.demo-bank.example من إعدادات العميل.",
    target: "known_error",
  },
  "ib-pool": {
    title: "استنفاد مجمّع الاتصالات بقاعدة بيانات الخدمات المصرفية عبر الإنترنت",
    description: "بطء الدخول يتزامن مع ذروة نهاية الشهر.",
    group: "AG-CORE-BANKING",
    workaround: "إعادة تشغيل مجمّع الاتصالات عند تجاوز زمن الدخول ١٠ ثوانٍ.",
    rootCause: "حجم المجمّع ثابت منذ الإطلاق ولا يغطي ذروة نهاية الشهر؛ ورُفع الحد مع مراقبة الاستخدام.",
    target: "resolved",
  },
  otp: {
    title: "تأخر رسائل رمز التحقق لدى بعض المشغّلين",
    description: "تتأخر الرسائل عند مشغّل واحد في أوقات الذروة.",
    group: "AG-CORE-BANKING",
    workaround: "تفعيل المسار الاحتياطي لدى المزوّد يدويًا.",
    target: "known_error",
  },
  card: {
    title: "انقطاع جلسة محوّل البطاقات مع الشبكة",
    description: "تنقطع الجلسة بعد تجديد المفاتيح الليلي.",
    group: "AG-CORE-BANKING",
    target: "investigating",
  },
  etl: {
    title: "فشل متكرر في التحميل الليلي نهاية الشهر",
    description: "يفشل التحميل عند تضاعف حجم الحركات.",
    group: "AG-DBA",
    workaround: "توسيع مساحة الجدول المؤقت قبل نهاية الشهر.",
    rootCause: "لا يُعاد حساب المساحة المؤقتة لمهمة التحميل مع نمو الحركات؛ أُضيف فحص سعة شهري.",
    target: "closed",
  },
  cert: {
    title: "شهادات داخلية تنتهي دون تنبيه",
    description: "انتهت شهادتان خلال ستة أشهر وسببتا انقطاعًا.",
    group: "AG-SERVERS",
    workaround: "مراجعة يدوية شهرية لقائمة الشهادات.",
    target: "known_error",
  },
};

// ─── Changes ──────────────────────────────────────────────────────────────────────────────────

export const STANDARD_TEMPLATES = [
  {
    code: "STD-RESTART",
    name: lt("إعادة تشغيل خادم تطبيقات", "Restart an application server"),
    category: "infrastructure",
    implementationPlan: "إخراج الخادم من موازن الأحمال، إعادة التشغيل، التحقق من فحوص السلامة، إعادته إلى الموازن.",
    testPlan: "فحوص السلامة وعيّنة معاملات.",
    rollbackPlan: "تشغيل النسخة السابقة من الخدمة.",
    ciClasses: ["server"] as CiClass[],
  },
  {
    code: "STD-DISK",
    name: lt("توسعة قرص خادم", "Extend a server disk"),
    category: "infrastructure",
    implementationPlan: "توسعة القرص من منصة المحاكاة ثم توسعة نظام الملفات دون إيقاف.",
    rollbackPlan: "لا يلزم؛ التوسعة لا تمس البيانات القائمة. استعادة لقطة القرص عند الحاجة.",
    ciClasses: ["server", "database"] as CiClass[],
  },
  {
    code: "STD-CERT",
    name: lt("تجديد شهادة داخلية", "Renew an internal certificate"),
    category: "security",
    implementationPlan: "إصدار الشهادة من الجهة الداخلية، تثبيتها، التحقق من سلسلة الثقة.",
    testPlan: "اتصال تجريبي من الأنظمة المعتمدة على الشهادة.",
    rollbackPlan: "إعادة تثبيت الشهادة السابقة قبل انتهائها.",
    ciClasses: ["server", "application", "network_device", "security_device"] as CiClass[],
  },
];

export interface ChangeSeed {
  title: string;
  category: "infrastructure" | "application" | "network" | "database" | "security" | "configuration" | "patch";
  cis: string[];
  service?: string;
  group: string;
  description: string;
}

export const NORMAL_CHANGES: ChangeSeed[] = [
  { title: "ترقية نسخة تطبيق الخدمات المصرفية عبر الإنترنت", category: "application", cis: ["IB Web", "srv-ib-01", "srv-ib-02"], service: "الخدمات المصرفية عبر الإنترنت", group: "AG-CORE-BANKING", description: "إصدار يتضمن تحسينات الأداء وتحديث مكتبات الواجهة." },
  { title: "تحديث قواعد جدار الحماية الخارجي للشركاء", category: "network", cis: ["fw-ext-01", "fw-ext-02"], group: "AG-SECOPS", description: "إضافة شريك مدفوعات جديد وإزالة قواعد غير مستخدمة." },
  { title: "زيادة ذاكرة خوادم النظام الأساسي", category: "infrastructure", cis: ["srv-cbs-01", "srv-cbs-02"], service: "الخدمات المصرفية الأساسية", group: "AG-SERVERS", description: "رفع الذاكرة استعدادًا لنمو الحسابات." },
  { title: "ترحيل قاعدة بيانات الموارد البشرية إلى إصدار أحدث", category: "database", cis: ["db-hr-01"], service: "الموارد البشرية والرواتب", group: "AG-DBA", description: "الإصدار الحالي يقترب من نهاية الدعم." },
  { title: "تفعيل التحقق متعدد العوامل لحسابات المورّدين", category: "security", cis: ["Identity and Access Platform", "vpn-gw-01"], group: "AG-SECOPS", description: "تطبيق المصادقة متعددة العوامل على وصول المورّدين عن بعد." },
  { title: "إضافة عقدة ثالثة لبوابة المدفوعات الفورية", category: "infrastructure", cis: ["Instant Payments Gateway", "srv-ips-01", "srv-ips-02"], service: "المدفوعات الفورية", group: "AG-CORE-BANKING", description: "رفع السعة استعدادًا لزيادة الحجم." },
  { title: "تحديث برمجيات الموزّعات المركزية", category: "network", cis: ["core-sw-01", "core-sw-02"], group: "AG-NETWORK", description: "إصدار ثابت يعالج خللًا في إعادة التوجيه." },
  { title: "تغيير جدول النسخ الاحتياطي لقواعد البيانات الحرجة", category: "configuration", cis: ["bkp-lib-01", "db-cbs-01", "db-card-01"], group: "AG-DBA", description: "تقديم النسخ الكامل ساعتين لتفادي تداخل التحميل الليلي." },
  { title: "إطلاق ميزة الدفع بالرمز في تطبيق الجوال", category: "application", cis: ["Channels API", "srv-api-01", "srv-api-02"], service: "تطبيق الجوال المصرفي", group: "AG-CORE-BANKING", description: "ميزة جديدة بعد اعتماد لجنة المنتجات." },
  { title: "تدوير مفاتيح وحدة أمن العتاد", category: "security", cis: ["hsm-01", "hsm-02", "Card Switch"], service: "المدفوعات بالبطاقات", group: "AG-SECOPS", description: "التدوير السنوي لمفاتيح التشفير الرئيسية." },
  { title: "نقل مهام التحميل الليلي إلى خادم جديد", category: "infrastructure", cis: ["DWH ETL", "srv-etl-01", "srv-etl-02"], service: "التقارير التنظيمية ومستودع البيانات", group: "AG-DBA", description: "استبدال خادم قديم خارج الضمان." },
  { title: "ضبط سياسة الاحتفاظ بسجلات الأمن", category: "configuration", cis: ["SIEM", "srv-siem-01"], group: "AG-SECOPS", description: "رفع مدة الاحتفاظ وفق سياسة السجلات المعتمدة." },
  { title: "تحديث موازن الأحمال للواجهات الخارجية", category: "network", cis: ["lb-01", "lb-02"], service: "الخدمات المصرفية عبر الإنترنت", group: "AG-NETWORK", description: "إصدار برمجيات يعالج ثغرة منشورة من المورّد." },
  { title: "تفعيل التشفير لقاعدة بيانات الخزينة", category: "database", cis: ["db-trs-01"], service: "الخزينة", group: "AG-DBA", description: "تشفير البيانات المخزنة بمفاتيح مُدارة." },
];

export const EMERGENCY_CHANGES: ChangeSeed[] = [
  { title: "إصلاح عاجل لخلل جلسات محوّل البطاقات", category: "application", cis: ["Card Switch", "srv-card-01", "srv-card-02"], service: "المدفوعات بالبطاقات", group: "AG-CORE-BANKING", description: "تصحيح من المورّد لإيقاف انقطاع الجلسة بعد تجديد المفاتيح." },
  { title: "حجب نطاقات تصيّد نشطة على جدار الحماية", category: "security", cis: ["fw-ext-01", "fw-ext-02"], group: "AG-SECOPS", description: "حملة تصيّد تستهدف عملاء البنك." },
  { title: "تطبيق تحديث أمني حرج على بوابة الشبكة الافتراضية", category: "security", cis: ["vpn-gw-01"], group: "AG-NETWORK", description: "تحديث المورّد لثغرة مستغلة." },
  { title: "إعادة توجيه رسائل التحقق إلى المزوّد الاحتياطي", category: "configuration", cis: ["cloud-sms-gateway", "Channels API"], service: "تطبيق الجوال المصرفي", group: "AG-CORE-BANKING", description: "تأخر حاد لدى المزوّد الأساسي." },
  { title: "زيادة مساحة الجدول المؤقت لمستودع البيانات", category: "database", cis: ["db-dwh-01"], service: "التقارير التنظيمية ومستودع البيانات", group: "AG-DBA", description: "لإكمال تحميل نهاية الشهر قبل موعد التقارير." },
];

export const PLANS = {
  implementationPlan: "١. أخذ نسخة احتياطية ولقطة. ٢. تطبيق التغيير وفق دليل المورّد. ٣. التحقق من فحوص السلامة والمعاملات التجريبية.",
  testPlan: "اختبار كامل على بيئة الاختبار المطابقة، ثم فحوص الدخان بعد التطبيق.",
  rollbackPlan: "استعادة اللقطة المأخوذة قبل التغيير خلال ٣٠ دقيقة وإبلاغ مكتب الخدمة.",
};

// ─── Catalog ──────────────────────────────────────────────────────────────────────────────────

const field = (key: string, type: CatalogField["type"], ar: string, en: string, extra: Partial<CatalogField> = {}): CatalogField => ({
  key,
  type,
  label: lt(ar, en),
  required: true,
  ...extra,
});

const options = (...pairs: Array<[string, string, string]>) => pairs.map(([value, ar, en]) => ({ value, label: lt(ar, en) }));

export interface CatalogSeed {
  code: string;
  name: { ar: string; en: string };
  description: { ar: string; en: string };
  category: "access" | "hardware" | "software" | "network" | "data" | "other";
  form: CatalogField[];
  approvalSteps: ApprovalStep[];
  group: string;
  expectedDays: number;
  /** Sample answers, cycled through by the seed. */
  answers: Array<Record<string, unknown>>;
  weight: number;
}

const step = (key: string, ar: string, en: string, roleKeys: ApprovalStep["roleKeys"]): ApprovalStep => ({
  key,
  name: lt(ar, en),
  roleKeys,
  permission: null,
  mode: "any",
  required: 1,
});

export const CATALOG: CatalogSeed[] = [
  {
    code: "ACC-SYSTEM",
    name: lt("صلاحية دخول إلى نظام", "Access to a system"),
    description: lt("صلاحية جديدة أو تعديل صلاحية على أحد أنظمة البنك.", "New or changed access to one of the bank's systems."),
    category: "access",
    form: [
      field("system", "select", "النظام", "System", {
        options: options(["cbs", "النظام المصرفي الأساسي", "Core banking"], ["treasury", "نظام الخزينة", "Treasury"], ["hr", "الموارد البشرية", "HR"], ["dwh", "مستودع البيانات", "Data warehouse"]),
      }),
      field("role", "text", "الدور المطلوب", "Role needed", { maxLength: 100 }),
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
      field("until", "date", "تنتهي في", "Ends on", { required: false }),
    ],
    approvalSteps: [step("cio", "اعتماد الرئيس التنفيذي للتقنية", "CIO approval", ["cio"])],
    group: "AG-SECOPS",
    expectedDays: 2,
    answers: [
      { system: "cbs", role: "موظف خدمة عملاء", justification: "انضمام إلى فريق الفرع الرئيسي." },
      { system: "dwh", role: "قراءة فقط", justification: "إعداد تقرير المخاطر الربعي." },
      { system: "treasury", role: "مستعرض", justification: "مراجعة تسويات نهاية الشهر." },
    ],
    weight: 5,
  },
  {
    code: "ACC-VPN",
    name: lt("صلاحية الشبكة الافتراضية الخاصة", "VPN access"),
    description: lt("وصول عن بعد لمدة محددة.", "Remote access for a set period."),
    category: "access",
    form: [
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
      field("days", "number", "المدة بالأيام", "Days", { min: 1, max: 90 }),
    ],
    approvalSteps: [step("cio", "اعتماد الرئيس التنفيذي للتقنية", "CIO approval", ["cio"])],
    group: "AG-NETWORK",
    expectedDays: 1,
    answers: [
      { justification: "العمل من موقع التعافي من الكوارث خلال الاختبار.", days: 14 },
      { justification: "مناوبة دعم خارج ساعات العمل.", days: 30 },
    ],
    weight: 3,
  },
  {
    code: "ACC-PRIV",
    name: lt("صلاحية حساب مميّز", "Privileged account access"),
    description: lt("حساب إداري عبر خزنة الصلاحيات المميزة، بموافقتين.", "An administrative account through the privileged access vault, with two approvals."),
    category: "access",
    form: [
      field("target", "text", "النظام أو الخادم", "System or server", { maxLength: 100 }),
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
      field("days", "number", "المدة بالأيام", "Days", { min: 1, max: 30 }),
    ],
    approvalSteps: [
      step("cio", "اعتماد الرئيس التنفيذي للتقنية", "CIO approval", ["cio"]),
      step("risk", "اعتماد المخاطر", "Risk approval", ["cro_cco"]),
    ],
    group: "AG-SECOPS",
    expectedDays: 1,
    answers: [{ target: "srv-cbs-01", justification: "ترقية مجدولة ضمن طلب تغيير معتمد.", days: 2 }],
    weight: 1,
  },
  {
    code: "HW-LAPTOP",
    name: lt("جهاز محمول", "Laptop"),
    description: lt("جهاز جديد أو بديل.", "A new or replacement laptop."),
    category: "hardware",
    form: [
      field("model", "select", "الطراز", "Model", { options: options(["standard", "قياسي", "Standard"], ["developer", "للمطوّرين", "Developer"]) }),
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
    ],
    approvalSteps: [],
    group: "AG-SD-L1",
    expectedDays: 5,
    answers: [{ model: "standard", justification: "موظف جديد." }, { model: "developer", justification: "الجهاز الحالي خارج الضمان." }],
    weight: 4,
  },
  {
    code: "HW-PERIPHERAL",
    name: lt("ملحقات (شاشة، فأرة، لوحة مفاتيح)", "Peripherals (monitor, mouse, keyboard)"),
    description: lt("ملحقات قياسية من المخزون.", "Standard peripherals from stock."),
    category: "hardware",
    form: [field("item", "select", "الملحق", "Item", { options: options(["monitor", "شاشة", "Monitor"], ["mouse", "فأرة", "Mouse"], ["keyboard", "لوحة مفاتيح", "Keyboard"], ["headset", "سماعة", "Headset"]) })],
    approvalSteps: [],
    group: "AG-SD-L1",
    expectedDays: 2,
    answers: [{ item: "monitor" }, { item: "headset" }, { item: "keyboard" }],
    weight: 5,
  },
  {
    code: "SW-INSTALL",
    name: lt("تثبيت برنامج", "Install software"),
    description: lt("برنامج من القائمة المعتمدة أو برنامج جديد يحتاج تقييمًا.", "Software from the approved list, or new software that needs a review."),
    category: "software",
    form: [
      field("software", "text", "اسم البرنامج", "Software name", { maxLength: 100 }),
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
      field("licensed", "checkbox", "لدى الإدارة ترخيص", "My department has a licence", { required: false }),
    ],
    approvalSteps: [step("change", "اعتماد مدير التغيير", "Change manager approval", ["change_manager"])],
    group: "AG-SD-L1",
    expectedDays: 3,
    answers: [{ software: "أداة تحليل إحصائي", justification: "نمذجة مخاطر الائتمان.", licensed: true }, { software: "محرر مخططات", justification: "توثيق الإجراءات.", licensed: false }],
    weight: 3,
  },
  {
    code: "NET-FW",
    name: lt("فتح منفذ في جدار الحماية", "Firewall port opening"),
    description: lt("اتصال جديد بين نظامين.", "A new connection between two systems."),
    category: "network",
    form: [
      field("source", "text", "المصدر", "Source", { maxLength: 100 }),
      field("destination", "text", "الوجهة", "Destination", { maxLength: 100 }),
      field("port", "number", "المنفذ", "Port", { min: 1, max: 65535 }),
      field("justification", "textarea", "المبرر", "Justification", { maxLength: 1000 }),
    ],
    approvalSteps: [step("change", "اعتماد مدير التغيير", "Change manager approval", ["change_manager"])],
    group: "AG-NETWORK",
    expectedDays: 3,
    answers: [{ source: "srv-etl-02", destination: "db-cbs-01", port: 1521, justification: "مهمة التحميل الجديدة." }],
    weight: 2,
  },
  {
    code: "DATA-EXTRACT",
    name: lt("استخراج بيانات", "Data extract"),
    description: lt("استخراج لمرة واحدة من مستودع البيانات، بموافقة المخاطر.", "A one-off extract from the data warehouse, approved by risk."),
    category: "data",
    form: [
      field("purpose", "textarea", "الغرض", "Purpose", { maxLength: 1000 }),
      field("period", "text", "الفترة", "Period", { maxLength: 60 }),
    ],
    approvalSteps: [step("risk", "اعتماد المخاطر", "Risk approval", ["cro_cco"])],
    group: "AG-DBA",
    expectedDays: 4,
    answers: [{ purpose: "تحليل المحافظ للجنة المخاطر.", period: "الربع الماضي" }],
    weight: 2,
  },
  {
    code: "MAIL-DL",
    name: lt("قائمة بريدية", "Distribution list"),
    description: lt("قائمة بريدية جديدة أو تعديل أعضاء قائمة.", "A new distribution list or a change to its members."),
    category: "other",
    form: [field("name", "text", "اسم القائمة", "List name", { maxLength: 100 })],
    approvalSteps: [],
    group: "AG-SD-L1",
    expectedDays: 1,
    answers: [{ name: "فريق مشروع التحول" }, { name: "لجنة الالتزام" }],
    weight: 2,
  },
];

// ─── Patches ──────────────────────────────────────────────────────────────────────────────────

export interface PatchSeed {
  reference: string;
  title: string;
  vendor: string;
  product: string;
  severity: "critical" | "high" | "medium" | "low";
  /** CI name prefixes the patch applies to. */
  targets: string[];
}

export const PATCH_SEEDS: PatchSeed[] = [
  { reference: "OSV-SA-{y}-{n}", title: "تحديث أمني لنواة نظام التشغيل", vendor: "مورّد نظام التشغيل", product: "Server OS (Linux)", severity: "high", targets: ["srv-cbs", "srv-ib", "srv-api", "srv-ips", "srv-esb", "srv-iam"] },
  { reference: "WSU-{y}-{n}", title: "التحديث الأمني الشهري لخوادم ويندوز", vendor: "مورّد نظام التشغيل", product: "Server OS (Windows)", severity: "high", targets: ["srv-trs", "srv-ad", "srv-mail", "srv-hr", "srv-reg", "srv-file", "srv-print"] },
  { reference: "DBV-CPU-{y}-{n}", title: "حزمة التحديثات الحرجة لقواعد البيانات", vendor: "مورّد قواعد البيانات", product: "RDBMS", severity: "critical", targets: ["db-cbs", "db-ib", "db-card"] },
  { reference: "NET-ADV-{y}-{n}", title: "تحديث برمجيات أجهزة الشبكة", vendor: "مورّد الشبكات", product: "Switch/Router OS", severity: "medium", targets: ["core-sw", "dc-rtr", "wan-rtr"] },
  { reference: "FW-PSIRT-{y}-{n}", title: "تحديث أمني لجدران الحماية", vendor: "مورّد الحماية", product: "Firewall OS", severity: "critical", targets: ["fw-ext", "fw-int"] },
  { reference: "LB-SA-{y}-{n}", title: "تحديث موازنات الأحمال", vendor: "مورّد الشبكات", product: "Load balancer", severity: "high", targets: ["lb-"] },
  { reference: "HSM-FW-{y}-{n}", title: "تحديث البرنامج الثابت لوحدات أمن العتاد", vendor: "مورّد وحدات الأمن", product: "HSM firmware", severity: "low", targets: ["hsm-"] },
  { reference: "PGV-{y}-{n}", title: "إصدار تصحيحي لقواعد البيانات مفتوحة المصدر", vendor: "مورّد قواعد البيانات مفتوحة المصدر", product: "Open-source RDBMS", severity: "medium", targets: ["db-ips", "db-iam", "db-esb"] },
];

export const RELEASES = [
  { key: "ib-1", name: "إصدار الخدمات المصرفية عبر الإنترنت — الربيع", version: "IB 2026.1" },
  { key: "ib-2", name: "إصدار الخدمات المصرفية عبر الإنترنت — الخريف", version: "IB 2026.2" },
  { key: "mb-6", name: "تطبيق الجوال — الإصدار السادس", version: "MB 6.0" },
  { key: "cbs", name: "ترقية النظام المصرفي الأساسي", version: "CBS 2027.1" },
];

// ─── Knowledge ────────────────────────────────────────────────────────────────────────────────

export const KB_ARTICLES: Array<{ title: string; body: string; category: string; language: "ar" | "en"; status: "published" | "draft"; reviewInDays: number }> = [
  { title: "فك قفل الحساب وتغيير كلمة المرور", body: "١. تحقق من هوية الموظف بسؤالي التحقق.\n٢. افتح أداة إدارة الهوية وابحث عن الحساب.\n٣. فك القفل واطلب من الموظف تغيير كلمة المرور فورًا.\n٤. ذكّره بتحديث كلمة المرور في البريد على الجوال لتفادي القفل مجددًا.", category: "الحسابات", language: "ar", status: "published", reviewInDays: 120 },
  { title: "إعداد الشبكة الافتراضية على جهاز جديد", body: "١. ثبّت عميل الشبكة الافتراضية من مركز البرامج.\n٢. اختر ملف التعريف الخاص بالبنك.\n٣. سجّل الدخول بحساب الشبكة والرمز من تطبيق المصادقة.\nإن انقطع الاتصال كل ساعة، راجع المقال الخاص بالبوابة الاحتياطية.", category: "الشبكات", language: "ar", status: "published", reviewInDays: 60 },
  { title: "Clearing a stuck print queue", body: "1. Open the print management console on srv-print-01.\n2. Pause the printer, cancel all jobs, restart the spooler service.\n3. Resume the printer and print a test page.\nIf jobs stick again within a day, raise an incident to AG-SERVERS.", category: "Printing", language: "en", status: "published", reviewInDays: 200 },
  { title: "الإبلاغ عن رسالة تصيّد", body: "لا تضغط الروابط ولا تفتح المرفقات. استخدم زر «الإبلاغ عن تصيّد» في البريد، أو أعد توجيه الرسالة كمرفق إلى فريق الأمن. سيتواصل معك الفريق إن لزم.", category: "الأمن", language: "ar", status: "published", reviewInDays: 90 },
  { title: "طلب صلاحية على نظام", body: "قدّم الطلب من كتالوج الخدمات (صلاحية دخول إلى نظام) وحدّد الدور والمبرر. يعتمد الرئيس التنفيذي للتقنية الطلب ثم ينفذه فريق الأمن خلال يومي عمل.", category: "الحسابات", language: "ar", status: "published", reviewInDays: 150 },
  { title: "Checking the nightly warehouse load", body: "The load dashboard lists each step with its duration. A failure at the accounts step usually means the temporary tablespace is full: extend it (standard change STD-DISK) and restart from the failed step.", category: "Data", language: "en", status: "published", reviewInDays: -10 },
  { title: "مراقبة انتهاء الشهادات الداخلية", body: "تُراجع قائمة الشهادات أول كل شهر. الشهادة التي تنتهي خلال ٤٥ يومًا تُجدد بتغيير قياسي (STD-CERT).", category: "الخوادم", language: "ar", status: "published", reviewInDays: -5 },
  { title: "إجراءات الصرّاف خارج الخدمة", body: "١. تأكد من الاتصال بالفرع.\n٢. اطلب من الفرع إعادة تشغيل الصرّاف.\n٣. إن استمر الخطأ، أنشئ بلاغًا لمزوّد الصيانة وسجّل رقمه في الحادثة.", category: "الفروع", language: "ar", status: "published", reviewInDays: 180 },
  { title: "تثبيت برنامج غير موجود في القائمة المعتمدة", body: "مسودة: الخطوات قيد المراجعة مع فريق الأمن.", category: "البرامج", language: "ar", status: "draft", reviewInDays: 30 },
];
