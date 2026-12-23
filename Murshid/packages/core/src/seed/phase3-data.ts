import type { LocalizedText } from "@murshid/shared";

/**
 * Phase 3 demo content for Demo Bank: Demo Bank's own working text (comments, review reasons,
 * internal audit findings). None of it is, or paraphrases, regulatory text.
 */

/** Controls whose official titles are confirmed get the matching skill; the rest follow their owner. */
export const CONTROL_SKILLS: Record<string, { skills: Array<{ key: string; level: number }>; certifications?: string[] }> = {
  "3.3.8": { skills: [{ key: "incident_management", level: 3 }], certifications: ["ITIL4"] },
  "3.3.9": { skills: [{ key: "problem_management", level: 3 }] },
  "3.4.9": { skills: [{ key: "patch_management", level: 3 }] },
};

export const OVERRIDE_REASONS = [
  "المرشح الأول يعمل على ترحيل النظام المصرفي حتى نهاية الشهر؛ اخترت الزميل الأقرب في الخبرة.",
  "Assigned to the engineer who ran last quarter's exercise, so the evidence stays consistent.",
  "طلب مدير الإدارة إسنادها لعضو الفريق الجديد بإشراف المالك لنقل المعرفة.",
  "The top candidate owns the control; we keep execution with someone else for a cleaner review.",
];

export const COMMENTS = [
  "بدأت بجمع السجلات من النظام، وسأرفع المسودة الأولى هذا الأسبوع.",
  "Draft is ready; I am waiting for the department head's signature before uploading.",
  "هل نعتمد نموذج المراجعة الجديد أم نكمل بالنموذج الحالي لهذا الربع؟",
  "Please use the template from the IT Governance share; the reviewer will look for the sign-off page.",
  "تم تحديث الإجراء بعد ملاحظات المراجع، والنسخة الثانية مرفوعة.",
  "The export from the ticketing tool covers the full quarter now.",
  "أحتاج موافقة فريق الأمن قبل مشاركة لقطات الشاشة.",
  "Meeting with the control owner booked for Sunday to walk through the evidence.",
];

export const BLOCK_REASONS = [
  "بانتظار اعتماد لجنة توجيه التقنية للسياسة المحدّثة.",
  "Waiting for the vendor to deliver the configuration export.",
  "النظام المصدر في فترة تجميد للتغييرات حتى نهاية الشهر.",
];

export const REJECT_REASONS = [
  "الوثيقة غير موقعة ولا يظهر فيها مالك. أرفق النسخة المعتمدة الموقعة.",
  "The export covers only one month; the requirement is the full quarter. Please upload the complete period.",
  "لا تظهر الفترة المغطاة ولا رقم الإصدار. حدّث الوثيقة وأعد رفعها.",
];

/** Improvement ideas the PMO has noted but not scheduled. */
export const BACKLOG_IDEAS: Array<{ title: LocalizedText; description: LocalizedText }> = [
  {
    title: { ar: "أتمتة جمع أدلة المراجعة الربعية من نظام التذاكر", en: "Automate quarterly evidence exports from the ticketing tool" },
    description: {
      ar: "تقرير مجدول يصدّر سجلات الحوادث والتغييرات كل ربع بدلاً من التصدير اليدوي.",
      en: "A scheduled report that exports incident and change records each quarter instead of manual exports.",
    },
  },
  {
    title: { ar: "قالب موحّد لمحاضر لجان الحوكمة", en: "One template for governance committee minutes" },
    description: {
      ar: "قالب يتضمن الحضور والقرارات والإجراءات وتوقيع الرئيس، لتسهيل مراجعة الأدلة.",
      en: "A template with attendance, decisions, actions and the chair's sign-off, so evidence reviews are quicker.",
    },
  },
  {
    title: { ar: "ورشة تعريفية لمالكي الضوابط الجدد", en: "Induction workshop for new control owners" },
    description: {
      ar: "جلسة لشرح دورة المهام والأدلة والمراجعة في كيوبترا.",
      en: "A session on the task, evidence and review cycle in QuPetra.",
    },
  },
];

export const SEND_BACK_REASONS = ["Evidence rejected; see the review notes on the evidence record."];

/** Internal audit findings handled as tasks outside the roadmap. Controls only where the official title is confirmed. */
export const AUDIT_FINDINGS: Array<{
  title: LocalizedText;
  description: LocalizedText;
  control?: string;
  priority: "medium" | "high" | "critical";
  /** Days from today to the due date. */
  due: number;
  evidence: LocalizedText[];
}> = [
  {
    title: { ar: "معالجة ملاحظة التدقيق IA-26-03: سجلات المراجعة بعد الحوادث الجسيمة", en: "Close audit finding IA-26-03: post-incident reviews for major incidents" },
    description: {
      ar: "لم تُوثَّق مراجعة ما بعد الحادث لحادثتين جسيمتين في الربع الثاني.",
      en: "Post-incident reviews were not recorded for two major incidents in Q2.",
    },
    control: "3.3.8",
    priority: "high",
    due: -24,
    evidence: [{ ar: "تقارير مراجعة ما بعد الحادث", en: "Post-incident review reports" }],
  },
  {
    title: { ar: "معالجة ملاحظة التدقيق IA-26-05: تحليل السبب الجذري للمشكلات المتكررة", en: "Close audit finding IA-26-05: root-cause analysis for recurring problems" },
    description: {
      ar: "ثلاث مشكلات متكررة بلا تحليل سبب جذري موثق.",
      en: "Three recurring problems have no documented root-cause analysis.",
    },
    control: "3.3.9",
    priority: "high",
    due: -9,
    evidence: [{ ar: "سجلات تحليل السبب الجذري", en: "Root-cause analysis records" }],
  },
  {
    title: { ar: "معالجة ملاحظة التدقيق IA-26-07: تأخر تحديثات الخوادم الحرجة", en: "Close audit finding IA-26-07: overdue patches on critical servers" },
    description: {
      ar: "تحديثات أمنية حرجة متأخرة على أربعة خوادم في بيئة الإنتاج.",
      en: "Critical security patches are overdue on four production servers.",
    },
    control: "3.4.9",
    priority: "critical",
    due: -4,
    evidence: [
      { ar: "تقرير تغطية التحديثات بعد المعالجة", en: "Patch coverage report after remediation" },
      { ar: "استثناءات معتمدة للخوادم المؤجلة", en: "Approved exceptions for deferred servers" },
    ],
  },
  {
    title: { ar: "معالجة ملاحظة التدقيق IA-26-08: مراجعة صلاحيات المستخدمين المميزين", en: "Close audit finding IA-26-08: privileged access review" },
    description: {
      ar: "لم تُستكمل المراجعة نصف السنوية لحسابات الصلاحيات المميزة.",
      en: "The half-yearly review of privileged accounts was not completed.",
    },
    priority: "high",
    due: 6,
    evidence: [{ ar: "محضر مراجعة الصلاحيات المعتمد", en: "Signed access review record" }],
  },
  {
    title: { ar: "تحديث سجل مخاطر التقنية للربع الرابع", en: "Update the IT risk register for Q4" },
    description: { ar: "مراجعة المخاطر وإضافة مخاطر مشروع الترحيل.", en: "Review risks and add the migration programme's risks." },
    priority: "medium",
    due: 12,
    evidence: [{ ar: "سجل المخاطر المحدّث", en: "Updated risk register" }],
  },
  {
    title: { ar: "اختبار خطة استمرارية الأعمال لنظام المدفوعات", en: "Test the payments system continuity plan" },
    description: { ar: "تمرين تحول إلى الموقع البديل مع فريق المدفوعات.", en: "Fail-over exercise to the secondary site with the payments team." },
    priority: "high",
    due: 26,
    evidence: [
      { ar: "تقرير نتائج التمرين", en: "Exercise results report" },
      { ar: "خطة المعالجة للملاحظات", en: "Remediation plan for the findings" },
    ],
  },
  {
    title: { ar: "اعتماد ميثاق لجنة توجيه التقنية المحدّث", en: "Approve the updated IT steering committee charter" },
    description: { ar: "عرض الميثاق المحدّث على اللجنة لاعتماده.", en: "Present the updated charter to the committee for approval." },
    priority: "medium",
    due: -38,
    evidence: [{ ar: "محضر اجتماع اللجنة", en: "Committee minutes" }],
  },
  {
    title: { ar: "مراجعة عقود الموردين الحرجين", en: "Review critical vendor contracts" },
    description: { ar: "التحقق من بنود مستوى الخدمة والتدقيق في عقود الموردين الحرجين.", en: "Check service-level and audit clauses in critical vendor contracts." },
    priority: "medium",
    due: 40,
    evidence: [{ ar: "قائمة التحقق من العقود", en: "Contract review checklist" }],
  },
  {
    title: { ar: "تدريب التوعية الأمنية للربع الرابع", en: "Q4 security awareness training" },
    description: { ar: "جلسات توعية لموظفي التقنية وتسجيل الحضور.", en: "Awareness sessions for IT staff, with attendance." },
    priority: "medium",
    due: -15,
    evidence: [{ ar: "سجل الحضور ونتائج الاختبار", en: "Attendance and quiz results" }],
  },
  {
    title: { ar: "توثيق مؤشرات أداء مكتب الخدمة", en: "Document service desk KPIs" },
    description: { ar: "تعريف المؤشرات ومصادر بياناتها ومسؤولياتها.", en: "Define the KPIs, their data sources and who owns them." },
    priority: "medium",
    due: 18,
    evidence: [{ ar: "وثيقة المؤشرات المعتمدة", en: "Approved KPI document" }],
  },
  {
    title: { ar: "إغلاق ملاحظات اختبار الاختراق السنوي", en: "Close the annual penetration test findings" },
    description: { ar: "معالجة الملاحظات عالية الخطورة وإعادة الاختبار.", en: "Fix the high-risk findings and re-test." },
    priority: "critical",
    due: -2,
    evidence: [{ ar: "تقرير إعادة الاختبار", en: "Re-test report" }],
  },
  {
    title: { ar: "تحديث سياسة النسخ الاحتياطي", en: "Update the backup policy" },
    description: { ar: "مواءمة السياسة مع مدد الاحتفاظ الجديدة.", en: "Align the policy with the new retention periods." },
    priority: "medium",
    due: 55,
    evidence: [{ ar: "السياسة المعتمدة", en: "Approved policy" }],
  },
];

/** A record that passes the coach's checks: owner, approval, version, a recent period, and the criteria it covers. */
export function goodEvidenceText(input: {
  title: string;
  item: string;
  owner: string;
  approver: string;
  periodStart: string;
  periodEnd: string;
  criteria: string[];
}): string {
  return [
    `# ${input.title}`,
    "",
    `Demo Bank (fictional) · ${input.item}`,
    "",
    `Version 1.0 · Prepared by: ${input.owner} (owner)`,
    `Approved by: ${input.approver} · Signed ${input.periodEnd}`,
    `Period covered: ${input.periodStart} to ${input.periodEnd}`,
    "",
    "## What this record shows",
    ...input.criteria.map((c) => `- ${c}`),
    "",
    "## Record",
    "The attached log extract and sign-off sheet cover every month of the period. Exceptions are listed with their approval.",
    "",
    `الإصدار 1.0 · أعده: ${input.owner} · معتمد من: ${input.approver}`,
  ].join("\n");
}

/** A first draft that a reviewer sends back: no owner, no sign-off, no version. */
export function weakEvidenceText(title: string): string {
  return [`# ${title}`, "", "Working notes collected from the team. To be completed."].join("\n");
}
