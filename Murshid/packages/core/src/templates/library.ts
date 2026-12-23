import type { LocalizedText } from "@murshid/shared";
import type { TemplateBody } from "./placeholders";

/**
 * The global template library (PLAN 5.4). These are Murshid's working templates: practice text
 * for a bank to adapt, never regulatory wording. Each one names the ITGF codes it helps with by
 * code only; it quotes no requirement. Placeholders are written {{name}} and listed in
 * PLACEHOLDER_LABELS; the tailoring step fills them from the tenant's context.
 */

export interface LibraryTemplate {
  key: string;
  kind: "policy" | "procedure" | "raci" | "committee_charter" | "kpi_sheet";
  title: LocalizedText;
  description: LocalizedText;
  /** "<FRAMEWORK-CODE>:<code>" of controls or domains. */
  controlRefs: string[];
  version: number;
  changeNote: string;
  body: TemplateBody;
}

const t = (ar: string, en: string): LocalizedText => ({ ar, en });

/** Every placeholder the library uses, with a label for the form. */
export const PLACEHOLDER_LABELS: Record<string, LocalizedText> = {
  organisation_name: t("اسم المنشأة", "Organisation name"),
  it_department: t("إدارة تقنية المعلومات", "IT department"),
  document_owner: t("مالك الوثيقة", "Document owner"),
  approval_authority: t("جهة الاعتماد", "Approving authority"),
  effective_date: t("تاريخ السريان", "Effective date"),
  review_cycle: t("دورة المراجعة", "Review cycle"),
  service_desk: t("مكتب الخدمة", "Service desk"),
  major_incident_manager: t("مدير الحوادث الكبرى", "Major incident manager"),
  p1_response: t("زمن الاستجابة للأولوية الأولى", "Priority 1 response time"),
  p1_resolution: t("زمن الحل للأولوية الأولى", "Priority 1 resolution time"),
  regulator_notification: t("إبلاغ الجهة الرقابية", "Regulator notification"),
  problem_manager: t("مدير المشكلات", "Problem manager"),
  critical_patch_days: t("مهلة التحديثات الحرجة", "Critical patch window"),
  high_patch_days: t("مهلة التحديثات العالية", "High patch window"),
  committee_name: t("اسم اللجنة", "Committee name"),
  committee_chair: t("رئيس اللجنة", "Committee chair"),
  meeting_frequency: t("دورية الاجتماعات", "Meeting frequency"),
  quorum: t("النصاب", "Quorum"),
};

const NOTE = t(
  "قالب عمل من كيوبترا لتكييفه داخلياً؛ ليس نصاً تنظيمياً رسمياً ولا يقتبس متطلبات البنك المركزي السعودي.",
  "A QUPETra working template for internal adaptation; it is not official regulatory text and quotes no SAMA requirement.",
);

export const TEMPLATE_NOTE = NOTE;

export const TEMPLATE_LIBRARY: LibraryTemplate[] = [
  {
    key: "incident-management-procedure",
    kind: "procedure",
    title: t("إجراء إدارة حوادث تقنية المعلومات", "IT incident management procedure"),
    description: t(
      "خطوات تسجيل الحوادث وتصنيفها وحلها وإغلاقها، والتصعيد، والحوادث الكبرى، والمراجعة بعد الحادثة.",
      "How incidents are logged, classified, resolved and closed; escalation, major incidents and post-incident review.",
    ),
    controlRefs: ["SAMA-ITGF:3.3.8"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "purpose",
          heading: t("الغرض", "Purpose"),
          body: t(
            "يحدد هذا الإجراء كيف تعيد {{organisation_name}} الخدمات التقنية إلى وضعها الطبيعي بأسرع وقت عند وقوع حادثة، مع الحد من أثرها على العملاء والعمليات.",
            "This procedure sets out how {{organisation_name}} restores IT services to normal as quickly as possible when an incident occurs, while limiting the impact on customers and operations.",
          ),
        },
        {
          key: "scope",
          heading: t("النطاق", "Scope"),
          body: t(
            "يسري على جميع الخدمات والأنظمة التي تديرها {{it_department}}، وعلى كل من يبلّغ عن حادثة أو يعالجها، بما في ذلك الموردون.\n- يستثنى من النطاق: طلبات الخدمة والتغييرات المخططة، ولكل منها إجراؤه.",
            "It applies to every service and system that {{it_department}} runs, and to everyone who reports or handles an incident, suppliers included.\n- Out of scope: service requests and planned changes, which have their own procedures.",
          ),
        },
        {
          key: "roles",
          heading: t("الأدوار والمسؤوليات", "Roles and responsibilities"),
          body: t(
            "- مالك الإجراء: {{document_owner}}.\n- {{service_desk}}: نقطة الاتصال الأولى؛ يسجل الحادثة ويصنفها ويحلها أو يحيلها.\n- فرق الدعم المتخصصة: تشخيص الحوادث المحالة وحلها.\n- {{major_incident_manager}}: يقود الاستجابة للحوادث الكبرى ويتولى التواصل.",
            "- Procedure owner: {{document_owner}}.\n- {{service_desk}}: first point of contact; logs, classifies and resolves or routes the incident.\n- Specialist support teams: diagnose and resolve routed incidents.\n- {{major_incident_manager}}: leads the response to major incidents and owns communication.",
          ),
        },
        {
          key: "steps",
          heading: t("خطوات الإجراء", "Procedure"),
          body: t(
            "- التسجيل: تُسجل كل حادثة في نظام إدارة الخدمات مع وصفها والخدمة المتأثرة ووقت اكتشافها.\n- التصنيف وتحديد الأولوية: تحدد الأولوية من مصفوفة الأثر والإلحاح، ويبدأ احتساب مهلة الخدمة.\n- التشخيص والحل: يُبحث في قاعدة المعرفة والأخطاء المعروفة أولاً، ثم تحال الحادثة إلى الفريق المختص عند الحاجة.\n- الإغلاق: تُغلق الحادثة بعد تأكيد المبلّغ أو بعد مضي ثلاثة أيام عمل دون اعتراض، مع توثيق السبب والحل.",
            "- Logging: every incident is logged in the service management tool with a description, the affected service and when it was detected.\n- Classification and priority: priority comes from the impact and urgency matrix, and the service-level clock starts.\n- Diagnosis and resolution: the knowledge base and known errors are checked first; the incident is routed to the right team when needed.\n- Closure: the incident is closed once the reporter confirms, or after three working days without objection, with the cause and fix recorded.",
          ),
        },
        {
          key: "targets",
          heading: t("مستويات الخدمة والتصعيد", "Service levels and escalation"),
          body: t(
            "- الأولوية الأولى: الاستجابة خلال {{p1_response}} والحل خلال {{p1_resolution}}.\n- عند بلوغ 75٪ من المهلة دون حل تُصعَّد الحادثة إلى قائد الفريق، وعند تجاوزها إلى {{document_owner}}.",
            "- Priority 1: respond within {{p1_response}} and resolve within {{p1_resolution}}.\n- At 75% of the target without a fix the incident escalates to the team lead, and to {{document_owner}} when the target is breached.",
          ),
        },
        {
          key: "major",
          heading: t("الحوادث الكبرى", "Major incidents"),
          body: t(
            "يعلن {{major_incident_manager}} الحادثة الكبرى، ويشكل فريق الاستجابة، ويحدّث أصحاب المصلحة كل ثلاثين دقيقة حتى تعود الخدمة. {{regulator_notification}}\nبعد كل حادثة كبرى تُعقد مراجعة خلال خمسة أيام عمل لتحديد السبب الجذري والدروس المستفادة، وتُفتح مشكلة عند الحاجة.",
            "The {{major_incident_manager}} declares a major incident, forms the response team and updates stakeholders every thirty minutes until service is restored. {{regulator_notification}}\nEvery major incident gets a review within five working days to find the root cause and lessons learned, and a problem is opened when needed.",
          ),
        },
        {
          key: "records",
          heading: t("السجلات والمراجعة", "Records and review"),
          body: t(
            "تحفظ سجلات الحوادث في نظام إدارة الخدمات وتُرفع تقارير شهرية عن الالتزام بمستويات الخدمة. يُراجع هذا الإجراء كل {{review_cycle}}، ويعتمده {{approval_authority}}، ويسري اعتباراً من {{effective_date}}.",
            "Incident records are kept in the service management tool and service-level performance is reported monthly. This procedure is reviewed every {{review_cycle}}, approved by {{approval_authority}}, and takes effect on {{effective_date}}.",
          ),
        },
      ],
    },
  },
  {
    key: "problem-management-procedure",
    kind: "procedure",
    title: t("إجراء إدارة المشكلات", "Problem management procedure"),
    description: t(
      "تحديد المشكلات وتحليل أسبابها الجذرية وتوثيق الأخطاء المعروفة ومنع تكرار الحوادث.",
      "Finding problems, analysing root causes, recording known errors and preventing incidents from recurring.",
    ),
    controlRefs: ["SAMA-ITGF:3.3.9"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "purpose",
          heading: t("الغرض", "Purpose"),
          body: t(
            "يهدف هذا الإجراء إلى أن تعالج {{organisation_name}} الأسباب الجذرية للحوادث المتكررة أو المؤثرة بدلاً من معالجة أعراضها فقط.",
            "This procedure makes {{organisation_name}} deal with the root causes of recurring or high-impact incidents rather than only their symptoms.",
          ),
        },
        {
          key: "triggers",
          heading: t("متى تُفتح مشكلة", "When a problem is opened"),
          body: t(
            "- بعد كل حادثة كبرى.\n- عند تكرار الحادثة نفسها ثلاث مرات خلال ثلاثين يوماً.\n- عند رصد اتجاه سلبي في تقارير الحوادث أو المراقبة.",
            "- After every major incident.\n- When the same incident recurs three times within thirty days.\n- When incident or monitoring reports show a worsening trend.",
          ),
        },
        {
          key: "steps",
          heading: t("خطوات الإجراء", "Procedure"),
          body: t(
            "- يسجل {{problem_manager}} المشكلة ويربطها بالحوادث ذات الصلة.\n- يُحلَّل السبب الجذري بأسلوب موثق، ويُسجل حل مؤقت عند توفره كخطأ معروف.\n- يُعالج السبب الجذري عبر طلب تغيير معتمد.\n- تُغلق المشكلة بعد التحقق من عدم تكرار الحوادث خلال فترة متابعة.",
            "- The {{problem_manager}} logs the problem and links the related incidents.\n- The root cause is analysed with a documented method; a workaround, when there is one, is recorded as a known error.\n- The root cause is fixed through an approved change.\n- The problem is closed once the incidents have not recurred during a follow-up period.",
          ),
        },
        {
          key: "review",
          heading: t("المراجعة", "Review"),
          body: t(
            "يملك هذا الإجراء {{document_owner}}، ويُراجع كل {{review_cycle}}، ويعتمده {{approval_authority}}.",
            "This procedure is owned by {{document_owner}}, reviewed every {{review_cycle}} and approved by {{approval_authority}}.",
          ),
        },
      ],
    },
  },
  {
    key: "patch-management-policy",
    kind: "policy",
    title: t("سياسة إدارة التحديثات الأمنية", "Patch management policy"),
    description: t(
      "مهل تطبيق التحديثات حسب خطورتها، والاختبار، والاستثناءات، والتقارير.",
      "Patch windows by severity, testing, exceptions and reporting.",
    ),
    controlRefs: ["SAMA-ITGF:3.4.9"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "statement",
          heading: t("بيان السياسة", "Policy statement"),
          body: t(
            "تلتزم {{organisation_name}} بتطبيق التحديثات الأمنية على أنظمتها في مهل تتناسب مع خطورتها، بعد اختبارها، ومن خلال إجراء إدارة التغيير.",
            "{{organisation_name}} applies security patches to its systems within windows that match their severity, after testing, and through change management.",
          ),
        },
        {
          key: "windows",
          heading: t("مهل التطبيق", "Patch windows"),
          body: t(
            "- التحديثات الحرجة: خلال {{critical_patch_days}} من صدورها.\n- التحديثات العالية: خلال {{high_patch_days}} من صدورها.\n- التحديثات المتوسطة والمنخفضة: ضمن دورة التحديث الشهرية.",
            "- Critical patches: within {{critical_patch_days}} of release.\n- High patches: within {{high_patch_days}} of release.\n- Medium and low patches: in the monthly patch cycle.",
          ),
        },
        {
          key: "exceptions",
          heading: t("الاستثناءات", "Exceptions"),
          body: t(
            "يُطلب الاستثناء كتابياً مع ضوابط تعويضية وتاريخ انتهاء، ويعتمده {{document_owner}}، ويُراجع قبل انتهائه.",
            "An exception is requested in writing with compensating controls and an expiry date, approved by {{document_owner}}, and reviewed before it expires.",
          ),
        },
        {
          key: "governance",
          heading: t("الحوكمة", "Governance"),
          body: t(
            "تُرفع نسبة الالتزام بالمهل شهرياً إلى {{approval_authority}}. تُراجع هذه السياسة كل {{review_cycle}} وتسري اعتباراً من {{effective_date}}.",
            "Compliance with the windows is reported monthly to {{approval_authority}}. This policy is reviewed every {{review_cycle}} and takes effect on {{effective_date}}.",
          ),
        },
      ],
    },
  },
  {
    key: "it-steering-committee-charter",
    kind: "committee_charter",
    title: t("ميثاق لجنة توجيه تقنية المعلومات", "IT steering committee charter"),
    description: t(
      "صلاحيات اللجنة وعضويتها واجتماعاتها وتقاريرها.",
      "The committee's mandate, membership, meetings and reporting.",
    ),
    controlRefs: ["SAMA-ITGF:3.1"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "mandate",
          heading: t("الصلاحيات", "Mandate"),
          body: t(
            "تشرف {{committee_name}} على استراتيجية تقنية المعلومات في {{organisation_name}} واستثماراتها ومخاطرها، وتتابع تنفيذ خارطة طريق الالتزام.",
            "The {{committee_name}} oversees the IT strategy, investments and risks of {{organisation_name}} and follows the delivery of the compliance roadmap.",
          ),
        },
        {
          key: "membership",
          heading: t("العضوية", "Membership"),
          body: t(
            "- الرئيس: {{committee_chair}}.\n- الأعضاء: ممثلو الأعمال والمخاطر والالتزام وأمن المعلومات و{{it_department}}.\n- النصاب: {{quorum}}.",
            "- Chair: {{committee_chair}}.\n- Members: representatives of the business, risk, compliance, information security and {{it_department}}.\n- Quorum: {{quorum}}.",
          ),
        },
        {
          key: "meetings",
          heading: t("الاجتماعات والتقارير", "Meetings and reporting"),
          body: t(
            "تجتمع اللجنة {{meeting_frequency}}، وتُوثق قراراتها في محاضر معتمدة، وترفع تقريراً دورياً إلى {{approval_authority}}.",
            "The committee meets {{meeting_frequency}}, records its decisions in approved minutes and reports regularly to {{approval_authority}}.",
          ),
        },
        {
          key: "review",
          heading: t("مراجعة الميثاق", "Charter review"),
          body: t(
            "يُراجع هذا الميثاق كل {{review_cycle}} ويسري اعتباراً من {{effective_date}}.",
            "This charter is reviewed every {{review_cycle}} and takes effect on {{effective_date}}.",
          ),
        },
      ],
    },
  },
  {
    key: "incident-management-raci",
    kind: "raci",
    title: t("مصفوفة المسؤوليات لإدارة الحوادث", "Incident management RACI"),
    description: t("من ينفذ ومن يُساءل ومن يُستشار ومن يُبلغ في كل مرحلة.", "Who is responsible, accountable, consulted and informed at each stage."),
    controlRefs: ["SAMA-ITGF:3.3.8"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "legend",
          heading: t("الرموز", "Legend"),
          body: t(
            "م: منفذ (R)، س: مساءل (A)، ش: مستشار (C)، ب: مُبلَّغ (I). المصفوفة لـ{{organisation_name}} ويملكها {{document_owner}}.",
            "R: responsible, A: accountable, C: consulted, I: informed. The matrix is for {{organisation_name}} and owned by {{document_owner}}.",
          ),
        },
        {
          key: "matrix",
          heading: t("المصفوفة", "Matrix"),
          body: t("", ""),
          table: {
            headers: [t("النشاط", "Activity"), t("{{service_desk}}", "{{service_desk}}"), t("فريق الدعم", "Support team"), t("{{major_incident_manager}}", "{{major_incident_manager}}"), t("{{document_owner}}", "{{document_owner}}")],
            rows: [
              [t("تسجيل الحادثة وتصنيفها", "Log and classify"), t("م/س", "R/A"), t("ب", "I"), t("ب", "I"), t("ب", "I")],
              [t("التشخيص والحل", "Diagnose and resolve"), t("ش", "C"), t("م", "R"), t("ب", "I"), t("س", "A")],
              [t("إعلان الحادثة الكبرى", "Declare a major incident"), t("ش", "C"), t("ش", "C"), t("م/س", "R/A"), t("ب", "I")],
              [t("التواصل مع أصحاب المصلحة", "Stakeholder updates"), t("ب", "I"), t("ش", "C"), t("م", "R"), t("س", "A")],
              [t("المراجعة بعد الحادثة", "Post-incident review"), t("ش", "C"), t("م", "R"), t("م", "R"), t("س", "A")],
            ],
          },
        },
      ],
    },
  },
  {
    key: "itsm-kpi-sheet",
    kind: "kpi_sheet",
    title: t("بطاقة مؤشرات أداء إدارة الحوادث والمشكلات", "Incident and problem KPI sheet"),
    description: t("المؤشرات ومستهدفاتها ومصادر بياناتها ودورية قياسها.", "Indicators, targets, data sources and measurement frequency."),
    controlRefs: ["SAMA-ITGF:3.3.8", "SAMA-ITGF:3.3.9"],
    version: 1,
    changeNote: "First library version",
    body: {
      sections: [
        {
          key: "intro",
          heading: t("المقدمة", "Introduction"),
          body: t(
            "تقيس {{organisation_name}} أداء إدارة الحوادث والمشكلات بالمؤشرات التالية، وتُرفع نتائجها شهرياً إلى {{approval_authority}}.",
            "{{organisation_name}} measures incident and problem management with the indicators below and reports the results monthly to {{approval_authority}}.",
          ),
        },
        {
          key: "kpis",
          heading: t("المؤشرات", "Indicators"),
          body: t("", ""),
          table: {
            headers: [t("المؤشر", "Indicator"), t("المستهدف", "Target"), t("المصدر", "Source"), t("الدورية", "Frequency")],
            rows: [
              [t("نسبة الحوادث المحلولة ضمن المهلة", "Incidents resolved within SLA"), t("95٪ أو أكثر", "95% or more"), t("نظام إدارة الخدمات", "Service management tool"), t("شهرياً", "Monthly")],
              [t("متوسط زمن الحل للأولوية الأولى", "Mean time to resolve P1"), t("{{p1_resolution}} أو أقل", "{{p1_resolution}} or less"), t("نظام إدارة الخدمات", "Service management tool"), t("شهرياً", "Monthly")],
              [t("نسبة الحوادث المعاد فتحها", "Reopened incidents"), t("5٪ أو أقل", "5% or less"), t("نظام إدارة الخدمات", "Service management tool"), t("شهرياً", "Monthly")],
              [t("المشكلات المغلقة بسبب جذري موثق", "Problems closed with a documented root cause"), t("90٪ أو أكثر", "90% or more"), t("سجل المشكلات", "Problem register"), t("ربع سنوي", "Quarterly")],
            ],
          },
        },
      ],
    },
  },
];
