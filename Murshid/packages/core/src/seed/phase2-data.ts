/**
 * Phase 2 demo content for Demo Bank: Murshid's own practice notes for the knowledge base, the
 * baseline ITGF assessment pattern, control owners and the roadmap goals. Everything here is
 * fictional demo data. The notes are Murshid's working guidance, written for the demo: they do
 * not quote or paraphrase SAMA text, and they say so at the top.
 */

export const NOTES_SOURCE = {
  code: "murshid-practice-notes",
  title: { ar: "ملاحظات كيوبترا العملية (تجريبية)", en: "QuPetra practice notes (demo)" },
  publisher: { ar: "كيوبترا", en: "QuPetra" },
  note: "QuPetra's own working notes for the demo. Not SAMA text; they do not replace the official framework.",
};

export const NOTES_EN = `# QuPetra practice notes (demo)

These are QuPetra's own working notes, written for the Demo Bank demonstration. They are not SAMA text, they do not quote the framework, and they do not replace the official publication. Use them to start a conversation with the control owner, not as a statement of what the regulation requires.

## 3.1 Information Technology Governance and Leadership

Banks that assess well here usually have an IT steering committee with a written charter, a standing agenda, minutes and a log of decisions with owners and due dates. The IT strategy is linked to the business strategy and reviewed at least once a year. Policies carry a version history, an owner, a review date and a record of who approved them.

## 3.2 IT Risk Management

A useful IT risk register names an owner for every risk, rates likelihood and impact on the bank's own scale, records the treatment plan and a review date, and shows which risks sit outside appetite. Reports to the risk committee follow a fixed rhythm, and accepted risks have an approver and an expiry date.

## 3.3 IT Operations Management

Operations teams that reach a formal level keep documented procedures and run books for routine work, monitor capacity and availability against agreed thresholds, and review the results with the service owners.

### 3.3.8 IT Incident Management

Practice that tends to convince an assessor: one place where every incident is logged (the service desk tool); classification by impact and urgency; a resolution target for each priority; escalation when a target is at risk; a major-incident process with a post-incident review; and a monthly report with volume, the share resolved within target and the reopen rate.

Evidence to collect: the approved incident procedure, a sample of tickets with timestamps, one or two post-incident reviews, and the last three monthly reports.

### 3.3.9 Problem Management

Practice: trend analysis of recurring incidents, root-cause analysis with a documented method, known-error records with workarounds, and a link from each problem to the change that fixes it. Open problems are reviewed every month with the operations manager.

Evidence to collect: the problem procedure, the problem register, and two completed root-cause analyses.

## 3.4 System Change Management

Every change to production is recorded, assessed for risk and approved before it is implemented. Emergency changes are reviewed after the fact. The person who builds a change is not the one who approves it, and deployment rights are limited to the people who need them.

### 3.4.9 Patch Management

Practice: an inventory of the systems in scope, a watch on vendor advisories, a risk rating for each patch, testing in a staging environment, and deployment timelines by severity set in the bank's own standard. Compliance against those timelines is measured, and every exception has an approver and an expiry date.

Evidence to collect: the patch standard, the latest compliance report, and the exception register.

## Maturity evidence, level by level

In QuPetra's working criteria, level 1 means the activity happens, even informally; level 2 adds a named owner and a repeatable practice; level 3 needs formal, documented and approved controls whose compliance is monitored, with key performance indicators that are measured. Collect evidence for the level you claim and for the one below it.
`;

export const NOTES_AR = `# ملاحظات كيوبترا العملية (تجريبية)

هذه ملاحظات عمل كتبتها كيوبترا لعرض البنك التجريبي. ليست نصاً صادراً عن البنك المركزي السعودي، ولا تقتبس الإطار، ولا تغني عن النشرة الرسمية. استخدمها لبدء النقاش مع مالك الضابط، لا بوصفها بياناً لما تتطلبه التعليمات.

## ملاحظات حول المجال 3.1

البنوك التي تحقق نتيجة جيدة هنا لديها عادة لجنة توجيهية لتقنية المعلومات بميثاق مكتوب وجدول أعمال ثابت ومحاضر وسجل قرارات بمالكين ومواعيد. وترتبط استراتيجية التقنية باستراتيجية الأعمال وتُراجع مرة في السنة على الأقل. ولكل سياسة سجل إصدارات ومالك وتاريخ مراجعة وسجل اعتماد.

## ملاحظات حول المجال 3.2

سجل مخاطر التقنية المفيد يحدد مالكاً لكل خطر، ويقيّم الاحتمال والأثر على مقياس البنك، ويوثق خطة المعالجة وتاريخ المراجعة، ويُظهر المخاطر التي تتجاوز حدود القبول. وتُرفع التقارير إلى لجنة المخاطر بانتظام، ولكل خطر مقبول من اعتمده وتاريخ انتهاء.

## ملاحظات حول الضابط 3.3.8

ممارسات تقنع المقيّم عادة: تسجيل كل الحوادث في مكان واحد هو نظام مكتب الخدمة، وتصنيفها حسب الأثر والأولوية، وهدف حل لكل أولوية، وتصعيد عند تعرض الهدف للخطر، وإجراء للحوادث الكبرى يتبعه تحليل بعد الحادث، وتقرير شهري بعدد الحوادث ونسبة ما حُل ضمن الهدف ونسبة إعادة الفتح.

الأدلة المطلوبة: إجراء الحوادث المعتمد، وعينة من التذاكر بأوقاتها، وتحليل أو اثنان بعد حوادث كبرى، وآخر ثلاثة تقارير شهرية.

## ملاحظات حول الضابط 3.3.9

ممارسات: تحليل اتجاهات الحوادث المتكررة، وتحليل السبب الجذري بمنهجية موثقة، وسجلات للأخطاء المعروفة مع الحلول المؤقتة، وربط كل مشكلة بالتغيير الذي يعالجها، ومراجعة المشكلات المفتوحة شهرياً.

## ملاحظات حول الضابط 3.4.9

ممارسات: حصر الأنظمة المشمولة، ومتابعة نشرات المورّدين، وتقييم خطورة كل تحديث، واختباره في بيئة اختبار، ومدد نشر حسب الخطورة يحددها معيار البنك نفسه. ويُقاس الالتزام بهذه المدد، ولكل استثناء من اعتمده وتاريخ انتهاء.

## أدلة النضج مستوى بمستوى

في معايير العمل لدى كيوبترا، يعني المستوى ١ أن النشاط يُنفَّذ ولو بشكل غير رسمي، ويضيف المستوى ٢ مالكاً محدداً وممارسة قابلة للتكرار، ويتطلب المستوى ٣ ضوابط رسمية موثقة ومعتمدة يُرصد الالتزام بها مع مؤشرات أداء تُقاس.
`;

/**
 * The baseline assessment. `answers` is the level the answers support (the mock suggestion is
 * cumulative: yes up to that level, not at the next). `confirm` is what the consultant confirms;
 * a different value records the AI decision as "modified". Status "suggested" stops after the AI
 * suggestion; "open" stops after the questions.
 */
export type ControlPlan =
  | { answers: number; confirm?: number; stop?: undefined }
  | { answers: number; stop: "suggested" }
  | { stop: "open" };

export const ASSESSMENT_PLAN: Record<string, ControlPlan> = {
  "3.1.1": { answers: 3 },
  "3.1.2": { answers: 2 },
  "3.1.3": { answers: 3 },
  "3.1.4": { answers: 2 },
  "3.1.5": { answers: 2 },
  "3.1.6": { answers: 1 },
  "3.1.7": { answers: 2 },
  "3.1.8": { answers: 3 },
  "3.1.9": { answers: 2 },
  "3.2.1": { answers: 2 },
  "3.2.2": { answers: 1 },
  "3.2.3": { answers: 2, confirm: 1 },
  "3.2.4": { stop: "open" },
  "3.3.1": { answers: 2 },
  "3.3.2": { answers: 3 },
  "3.3.3": { answers: 2 },
  "3.3.4": { answers: 1 },
  "3.3.5": { answers: 2 },
  "3.3.6": { answers: 3 },
  "3.3.7": { answers: 2 },
  "3.3.8": { answers: 2 },
  "3.3.9": { answers: 1 },
  "3.3.10": { answers: 1 },
  "3.3.11": { answers: 2 },
  "3.4.1": { answers: 2 },
  "3.4.2": { answers: 1 },
  "3.4.3": { answers: 2 },
  "3.4.4": { answers: 0 },
  "3.4.5": { answers: 1 },
  "3.4.6": { answers: 2 },
  "3.4.7": { answers: 1 },
  "3.4.8": { answers: 2 },
  "3.4.9": { answers: 2 },
  "3.4.10": { answers: 1, stop: "suggested" },
  "3.4.11": { answers: 2, stop: "suggested" },
};

/** Control owners by control code (handles from data.ts). */
export const CONTROL_OWNERS: Record<string, string> = {
  "3.1.1": "lama.alsubaie",
  "3.1.2": "lama.alsubaie",
  "3.1.3": "turki.almutairi",
  "3.1.4": "turki.almutairi",
  "3.1.5": "ziyad.alrashidi",
  "3.1.6": "ziyad.alrashidi",
  "3.1.7": "lama.alsubaie",
  "3.1.8": "turki.almutairi",
  "3.1.9": "ziyad.alrashidi",
  "3.2.1": "tariq.alzahrani",
  "3.2.2": "tariq.alzahrani",
  "3.2.3": "shahad.almalki",
  "3.2.4": "shahad.almalki",
  "3.3.1": "saad.alghamdi",
  "3.3.2": "nasser.albaqami",
  "3.3.3": "nasser.albaqami",
  "3.3.4": "sultan.alqurashi",
  "3.3.5": "sultan.alqurashi",
  "3.3.6": "saad.alghamdi",
  "3.3.7": "nasser.albaqami",
  "3.3.8": "mona.alhajri",
  "3.3.9": "hind.alrashid",
  "3.3.10": "hind.alrashid",
  "3.3.11": "sultan.alqurashi",
  "3.4.1": "ibrahim.alsulami",
  "3.4.2": "ibrahim.alsulami",
  "3.4.3": "yousef.alanazi",
  "3.4.4": "ibrahim.alsulami",
  "3.4.5": "yousef.alanazi",
  "3.4.6": "ibrahim.alsulami",
  "3.4.7": "yousef.alanazi",
  "3.4.8": "ibrahim.alsulami",
  "3.4.9": "yousef.alanazi",
  "3.4.10": "yousef.alanazi",
  "3.4.11": "ibrahim.alsulami",
};

/** Answer notes that make the wizard look used. Keyed by control code, then question key. */
export const ANSWER_NOTES: Record<string, Record<string, string>> = {
  "3.3.8": {
    activity_performed: "كل الحوادث تُسجَّل في نظام مكتب الخدمة منذ ٢٠٢٤.",
    l3_kpis: "تقرير شهري بعدد الحوادث فقط؛ لا يُقاس الالتزام بأهداف الحل بعد.",
  },
  "3.3.9": { owner_assigned: "لا يوجد مالك معيّن لإدارة المشكلات؛ يتولاها فريق التشغيل عند الحاجة." },
  "3.4.9": { l3_compliance_monitoring: "تقرير ربع سنوي من فريق البنية التحتية، دون مراجعة مستقلة." },
};

export const RATIONALE: Record<number, string> = {
  0: "لا تتوفر ممارسة فعلية لهذا الضابط حتى الآن؛ المستوى ٠ إلى أن يبدأ التطبيق.",
  1: "النشاط يُنفَّذ فعلياً، لكن دون مالك محدد أو إجراء قابل للتكرار.",
  2: "للضابط مالك محدد وممارسة متكررة، ولم تكتمل بعد عناصر المستوى ٣ (التوثيق الرسمي ورصد الالتزام ومؤشرات الأداء).",
  3: "ضوابط رسمية موثقة ومعتمدة، ويُرصد الالتزام بها مع مؤشرات أداء تُقاس. الأدلة كافية لهذه الفترة.",
};

export const CHANGED_RATIONALE =
  "الإجابات تدعم المستوى ٢، لكن المقابلة مع الفريق أظهرت أن المالك المعيّن غادر ولم يُعيَّن بديل؛ أثبّت المستوى ١ حتى يُعيَّن مالك جديد.";

export const GOALS = [
  {
    key: "level3",
    statement: {
      ar: "الوصول إلى المستوى ٣ في كل ضوابط إطار حوكمة تقنية المعلومات خلال ١٢ شهراً",
      en: "Reach level 3 in every IT Governance Framework control within 12 months",
    },
    targetLevel: 3,
    months: 12,
    /**
     * Months from the first of this month to the roadmap's start. The approved programme started
     * three months ago, so Phase 3's seed has finished, overdue and current work to show.
     */
    startOffsetMonths: -3,
    /** approved: consultant then CIO approve; awaiting_cio: the consultant approved, the CIO has not decided. */
    outcome: "approved" as const,
  },
  {
    key: "level4",
    statement: {
      ar: "الوصول إلى المستوى ٤ في ضوابط الإطار خلال ٢٤ شهراً",
      en: "Reach level 4 across the framework within 24 months",
    },
    targetLevel: 4,
    months: 24,
    startOffsetMonths: 1,
    outcome: "awaiting_cio" as const,
  },
];
