import { z } from "zod";
import type { SourceDocument } from "../types";
import { GeneratedTextSchema, REGULATORY_TEXT_RULE, UNTRUSTED_CONTENT_RULE, type GeneratedText, type StructuredPrompt } from "./types";

/**
 * Phase 5 prompts: template tailoring, the mock inspector and regulatory impact analysis. Each
 * mock is deterministic and built only from its input, so every feature demos without a key.
 */

const t = (ar: string, en: string): GeneratedText => ({ ar, en });

// ---------------------------------------------------------------------------------------------
// Template tailoring

export const TemplateTailoringSchema = z.object({
  values: z
    .array(z.object({ name: z.string().describe("Placeholder name exactly as given"), value: GeneratedTextSchema }))
    .describe("A value for each placeholder you can fill from the context"),
  sectionNotes: z
    .array(z.object({ sectionKey: z.string(), text: GeneratedTextSchema }))
    .max(8)
    .describe("Short paragraphs that adapt a section to this organisation; optional"),
  summary: GeneratedTextSchema.describe("Two sentences: what you adapted and what the owner must still check"),
  sourceChunkIds: z.array(z.string()),
});
export type TemplateTailoring = z.infer<typeof TemplateTailoringSchema>;

export interface TemplateTailoringInput {
  template: { title: string; kind: string; sections: Array<{ key: string; heading: string }> };
  placeholders: Array<{ name: string; label: string }>;
  organisation: {
    name: GeneratedText;
    members: number;
    departments: string[];
    groups: Array<{ code: string; name: GeneratedText }>;
    /** Priority 1 response and resolution targets from the tenant's SLA policy, when known. */
    p1Targets: { response: string; resolution: string } | null;
  };
  effectiveDate: string;
  documents: SourceDocument[];
}

export const templateTailoring: StructuredPrompt<TemplateTailoringInput, TemplateTailoring> = {
  kind: "structured",
  id: "template.tailor",
  version: 3,
  feature: "template.tailor",
  effort: "low",
  maxTokens: 8000,
  schemaName: "TemplateTailoring",
  schema: TemplateTailoringSchema,
  system: `You adapt a document template (a policy, procedure, RACI matrix, committee charter or KPI sheet) to one Saudi bank. Fill the template's placeholders from the organisation's context: its name, departments, support groups, size and service-level targets. Where the context does not give a value, propose a sensible, conservative default and say in the summary that the owner must confirm it. You may add a few short paragraphs that make a section fit this organisation; never remove or contradict the template's text.

The document is owned and approved by the bank; it is not regulatory text. Do not state regulatory deadlines, thresholds or clause numbers as if a regulator set them.

Write every value in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Template: ${input.template.title} (${input.template.kind})`,
      `Sections: ${input.template.sections.map((s) => `${s.key} = ${s.heading}`).join("; ")}`,
      `Placeholders:\n${input.placeholders.map((p) => `- ${p.name}: ${p.label}`).join("\n")}`,
      `Organisation: ${input.organisation.name.en} / ${input.organisation.name.ar}; ${input.organisation.members} people`,
      `Departments: ${input.organisation.departments.join(", ") || "(none recorded)"}`,
      `Support groups: ${input.organisation.groups.map((g) => `${g.code} ${g.name.en}`).join(", ") || "(none recorded)"}`,
      input.organisation.p1Targets
        ? `Priority 1 targets: respond ${input.organisation.p1Targets.response}, resolve ${input.organisation.p1Targets.resolution}`
        : "",
      `Effective date: ${input.effectiveDate}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockTailoring(input),
};

function arabicDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

function mockTailoring(input: TemplateTailoringInput): TemplateTailoring {
  const org = input.organisation;
  const it = org.departments.find((d) => /تقنية|IT|Technology/i.test(d));
  const desk = org.groups.find((g) => /desk|SD|L1/i.test(`${g.code} ${g.name.en}`));
  const p1 = org.p1Targets;
  const defaults: Record<string, GeneratedText> = {
    organisation_name: org.name,
    it_department: it ? t(it, it) : t("إدارة تقنية المعلومات", "the IT department"),
    document_owner: t("مدير عمليات تقنية المعلومات", "Head of IT Operations"),
    approval_authority: t("لجنة توجيه تقنية المعلومات", "the IT Steering Committee"),
    // In Arabic words: a hyphenated ISO date inside Arabic text reads back to front (3-1-2027).
    effective_date: t(arabicDate(input.effectiveDate), input.effectiveDate),
    review_cycle: t("12 شهراً", "12 months"),
    service_desk: desk ? desk.name : t("مكتب الخدمة", "the service desk"),
    major_incident_manager: t("مدير الحوادث الكبرى المناوب", "on-call major incident manager"),
    p1_response: p1 ? t(p1.response, p1.response) : t("15 دقيقة", "15 minutes"),
    p1_resolution: p1 ? t(p1.resolution, p1.resolution) : t("4 ساعات", "4 hours"),
    regulator_notification: t(
      "ويُبلِّغ فريق الالتزام الجهات الرقابية وفق متطلبات الإبلاغ السارية لدى المنشأة.",
      "The compliance team notifies regulators under the organisation's applicable reporting requirements.",
    ),
    problem_manager: t("مدير المشكلات", "problem manager"),
    critical_patch_days: t("14 يوماً", "14 days"),
    high_patch_days: t("30 يوماً", "30 days"),
    committee_name: t("لجنة توجيه تقنية المعلومات", "IT Steering Committee"),
    committee_chair: t("الرئيس التنفيذي", "the Chief Executive Officer"),
    meeting_frequency: t("مرة كل ربع سنة على الأقل", "at least once a quarter"),
    quorum: t("أغلبية الأعضاء بمن فيهم الرئيس أو نائبه", "a majority of members, including the chair or deputy"),
  };
  const values = input.placeholders.filter((p) => defaults[p.name]).map((p) => ({ name: p.name, value: defaults[p.name]! }));
  const sectionNotes: TemplateTailoring["sectionNotes"] = [];
  const support = org.groups.filter((g) => g !== desk).slice(0, 4);
  if (input.template.sections.some((s) => s.key === "roles") && support.length) {
    sectionNotes.push({
      sectionKey: "roles",
      text: t(
        `فرق الدعم المتخصصة في ${org.name.ar}: ${support.map((g) => g.name.ar).join("، ")}.`,
        `Specialist support teams at ${org.name.en}: ${support.map((g) => g.name.en).join(", ")}.`,
      ),
    });
  }
  if (input.template.sections.some((s) => s.key === "scope") && org.members >= 30) {
    sectionNotes.push({
      sectionKey: "scope",
      text: t(
        "يغطي الإجراء ساعات العمل الرسمية وفترة المناوبة خارجها، ويُطبَّق على الفروع والمكاتب الإقليمية.",
        "The procedure covers business hours and the on-call period outside them, and applies to branches and regional offices.",
      ),
    });
  }
  const unfilled = input.placeholders.filter((p) => !defaults[p.name]).map((p) => p.name);
  return {
    values,
    sectionNotes,
    summary: t(
      `كُيِّف القالب لـ${org.name.ar} من بيانات المنشأة${p1 ? " ومستويات الخدمة المعتمدة" : ""}. على مالك الوثيقة تأكيد المهل والأدوار المقترحة${unfilled.length ? ` واستكمال: ${unfilled.join("، ")}` : ""} قبل طلب الاعتماد.`,
      `Tailored for ${org.name.en} from the organisation's records${p1 ? " and its approved service levels" : ""}. The document owner must confirm the proposed windows and roles${unfilled.length ? ` and fill in: ${unfilled.join(", ")}` : ""} before asking for approval.`,
    ),
    sourceChunkIds: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Mock inspection: the inspector's plan (evidence requests and probing questions)

export const InspectionPlanSchema = z.object({
  opening: GeneratedTextSchema.describe("What the inspection covers and how it will run, two sentences"),
  items: z
    .array(
      z.object({
        controlCode: z.string().describe("Control code exactly as given"),
        kind: z.enum(["evidence_request", "question"]),
        criterionKey: z.string().nullable().describe("For an evidence request: the criterion key it tests"),
        prompt: GeneratedTextSchema,
      }),
    )
    .min(1)
    .max(30),
  sourceChunkIds: z.array(z.string()),
});
export type InspectionPlan = z.infer<typeof InspectionPlanSchema>;

export interface InspectionControlBrief {
  code: string;
  title: string;
  level: number | null;
  target: number;
  criteria: Array<{ key: string; text: string; met: boolean }>;
  openTasks: number;
}

export interface InspectionPlanInput {
  frameworkName: string;
  scope: string;
  controls: InspectionControlBrief[];
  documents: SourceDocument[];
}

export const inspectionPlan: StructuredPrompt<InspectionPlanInput, InspectionPlan> = {
  kind: "structured",
  id: "inspection.plan",
  version: 2,
  feature: "inspection.plan",
  effort: "medium",
  maxTokens: 8000,
  schemaName: "InspectionPlan",
  schema: InspectionPlanSchema,
  system: `You play a supervisory inspector rehearsing an on-site review with a Saudi bank, so the bank can find its gaps before a real inspection. This is a practice exercise; you do not speak for SAMA.

For the sampled controls, request the evidence an inspector would ask to see for each criterion that matters most, and ask probing questions about how the control actually operates: who does it, how often, what records it leaves, how exceptions are handled. Be specific to the control's maturity and gaps; prefer one sharp request over several vague ones. At most two items per control.

Use only the control codes and criterion keys you are given. Write every prompt in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Framework: ${input.frameworkName}`,
      `Scope: ${input.scope}`,
      `Sampled controls (code | title | level → target | criteria met? | open tasks):\n${input.controls
        .map(
          (c) =>
            `- ${c.code} | ${c.title || "(title pending)"} | ${c.level ?? "not assessed"} → ${c.target} | ${c.criteria.map((k) => `${k.key}:${k.met ? "met" : "not met"}`).join(", ")} | ${c.openTasks}`,
        )
        .join("\n")}`,
    ].join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockInspectionPlan(input),
};

const CRITERION_ASK: Record<string, GeneratedText> = {
  "L3-DOCUMENTATION": t("قدّموا السياسة أو الإجراء المعتمد لهذا الضابط مع محضر الاعتماد وتاريخ آخر مراجعة.", "Provide the approved policy or procedure for this control, with the approval record and the date of its last review."),
  "L3-FORMAL-CONTROLS": t("قدّموا ما يثبت تطبيق الضابط فعلياً: عينة من السجلات التشغيلية للأشهر الثلاثة الماضية.", "Show that the control operates: a sample of operating records from the last three months."),
  "L3-COMPLIANCE-MONITORING": t("قدّموا آخر تقرير لرصد الالتزام بهذا الضابط وما اتُّخذ بشأن ملاحظاته.", "Provide the latest compliance monitoring report for this control and the follow-up on its findings."),
  "L3-KPIS": t("قدّموا مؤشرات الأداء المعتمدة لهذا الضابط وقياساتها للأشهر الثلاثة الماضية.", "Provide the approved KPIs for this control and their measurements for the last three months."),
};

function mockInspectionPlan(input: InspectionPlanInput): InspectionPlan {
  const items: InspectionPlan["items"] = [];
  for (const c of input.controls) {
    const unmet = c.criteria.find((k) => !k.met) ?? c.criteria[0];
    if (unmet) {
      items.push({
        controlCode: c.code,
        kind: "evidence_request",
        criterionKey: unmet.key,
        prompt: CRITERION_ASK[unmet.key] ?? t(`قدّموا الدليل على تحقق المعيار ${unmet.key}.`, `Provide evidence that criterion ${unmet.key} is met.`),
      });
    }
    const below = (c.level ?? 0) < c.target;
    items.push({
      controlCode: c.code,
      kind: "question",
      criterionKey: null,
      prompt: below
        ? t(
            `مستوى الضابط ${c.code} أدنى من المستهدف. ما الذي يمنع الوصول إليه، ومن يتابع الخطة، ومتى ستكتمل؟`,
            `Control ${c.code} is below its target level. What is holding it back, who follows the plan, and when will it be complete?`,
          )
        : t(
            `صِفوا كيف يُطبَّق الضابط ${c.code} في الممارسة: من ينفذه، وبأي دورية، وكيف تُعالَج الاستثناءات؟`,
            `Describe how control ${c.code} works in practice: who performs it, how often, and how exceptions are handled.`,
          ),
    });
  }
  return {
    opening: t(
      `تفتيش تجريبي على ${input.scope} يشمل ${input.controls.length} ضوابط مختارة: طلبات أدلة وأسئلة استيضاحية تُقيَّم وفق معايير ثابتة. هذا تمرين داخلي لا يمثل البنك المركزي السعودي.`,
      `A mock inspection of ${input.scope} covering ${input.controls.length} sampled controls: evidence requests and probing questions scored against a fixed rubric. This is an internal exercise and does not represent SAMA.`,
    ),
    items,
    sourceChunkIds: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Mock inspection: findings and recommendations after the rubric has scored the answers

export const InspectionFindingsSchema = z.object({
  summary: GeneratedTextSchema.describe("The readiness verdict in three sentences"),
  gaps: z
    .array(z.object({ ref: z.string().describe("Gap ref exactly as given"), title: GeneratedTextSchema, recommendation: GeneratedTextSchema }))
    .describe("One entry per gap you were given"),
});
export type InspectionFindings = z.infer<typeof InspectionFindingsSchema>;

export interface InspectionFindingsInput {
  scope: string;
  readiness: number;
  rating: "ready" | "partially_ready" | "not_ready";
  gaps: Array<{ ref: string; controlCode: string; severity: string; issue: string; criterionKey: string | null }>;
}

export const inspectionFindings: StructuredPrompt<InspectionFindingsInput, InspectionFindings> = {
  kind: "structured",
  id: "inspection.findings",
  version: 3,
  feature: "inspection.findings",
  effort: "low",
  maxTokens: 6000,
  schemaName: "InspectionFindings",
  schema: InspectionFindingsSchema,
  system: `You write up the result of a practice inspection at a Saudi bank. The scores and gaps were set by a fixed rubric; do not change them. For each gap, give a short title and one concrete recommendation that a team could turn into a task. Then summarise the readiness verdict. Write in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: () => [],
  user: (input) =>
    [
      `Scope: ${input.scope}`,
      `Readiness: ${Math.round(input.readiness * 100)}% (${input.rating})`,
      `Gaps (ref | control | severity | issue | criterion):\n${input.gaps.map((g) => `- ${g.ref} | ${g.controlCode} | ${g.severity} | ${g.issue} | ${g.criterionKey ?? "-"}`).join("\n")}`,
    ].join("\n\n"),
  citedChunkIds: () => [],
  mock: (input) => mockFindings(input),
};

const RATING_TEXT: Record<InspectionFindingsInput["rating"], GeneratedText> = {
  ready: t("جاهز", "ready"),
  partially_ready: t("جاهز جزئياً", "partially ready"),
  not_ready: t("غير جاهز", "not ready"),
};

const CRITERION_FIX: Record<string, GeneratedText> = {
  "L3-DOCUMENTATION": t("توثيق الإجراء واعتماده من الجهة المختصة ونشره للفرق المعنية", "document the procedure, have it approved and publish it to the teams"),
  "L3-FORMAL-CONTROLS": t("تشغيل الضابط وفق الإجراء المعتمد وحفظ سجلات شهرية تثبت ذلك", "operate the control under the approved procedure and keep monthly records that show it"),
  "L3-COMPLIANCE-MONITORING": t("إعداد تقرير رصد التزام شهري ومتابعة ملاحظاته حتى الإغلاق", "produce a monthly compliance monitoring report and follow its findings to closure"),
  "L3-KPIS": t("اعتماد مؤشرات أداء للضابط وقياسها شهرياً ورفعها للجنة المختصة", "approve KPIs for the control, measure them monthly and report them to the committee"),
};

const CRITERION_NAME: Record<string, GeneratedText> = {
  "L3-DOCUMENTATION": t("التوثيق والاعتماد", "documentation and approval"),
  "L3-FORMAL-CONTROLS": t("تطبيق الضابط فعلياً", "the control in operation"),
  "L3-COMPLIANCE-MONITORING": t("رصد الالتزام", "compliance monitoring"),
  "L3-KPIS": t("مؤشرات الأداء", "KPIs"),
};

function mockFindings(input: InspectionFindingsInput): InspectionFindings {
  const high = input.gaps.filter((g) => g.severity === "high").length;
  const rating = RATING_TEXT[input.rating];
  return {
    summary: t(
      `نتيجة التفتيش التجريبي على ${input.scope}: ${rating.ar} بنسبة جاهزية ${Math.round(input.readiness * 100)}٪. رُصدت ${input.gaps.length} فجوات منها ${high} عالية الخطورة. يُوصى بمعالجة الفجوات العالية قبل أي تفتيش فعلي.`,
      `Mock inspection of ${input.scope}: ${rating.en}, with ${Math.round(input.readiness * 100)}% readiness. ${input.gaps.length} gaps were found, ${high} of them high severity. Close the high-severity gaps before any real inspection.`,
    ),
    gaps: input.gaps.map((g) => {
      const fix = (g.criterionKey && CRITERION_FIX[g.criterionKey]) || t("تقديم إجابة موثقة بسجلات تشغيلية تثبت تطبيق الضابط", "give a documented answer backed by operating records that show the control working");
      return {
        ref: g.ref,
        // The criterion by name: its key (L3-KPIS) would sit untranslated in an Arabic sentence.
        title: g.criterionKey
          ? t(
              `الضابط ${g.controlCode}: دليل غير كافٍ على ${(CRITERION_NAME[g.criterionKey] ?? t(g.criterionKey, g.criterionKey)).ar}`,
              `Control ${g.controlCode}: insufficient evidence of ${(CRITERION_NAME[g.criterionKey] ?? t(g.criterionKey, g.criterionKey)).en}`,
            )
          : t(`الضابط ${g.controlCode}: إجابة غير مقنعة عن طريقة التطبيق`, `Control ${g.controlCode}: unconvincing answer on how it operates`),
        recommendation: t(`للضابط ${g.controlCode}: ${fix.ar}.`, `For control ${g.controlCode}: ${fix.en}.`),
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Regulatory watch: impact of a circular on the tenant's controls

export const RegulatoryImpactSchema = z.object({
  summary: GeneratedTextSchema.describe("What the update changes for this bank, two or three sentences"),
  impacts: z
    .array(
      z.object({
        controlRef: z.string().describe("Control reference exactly as given (FRAMEWORK:code)"),
        impactType: z.enum(["new", "changed", "retired"]),
        rationale: GeneratedTextSchema,
        tasks: z
          .array(
            z.object({
              title: GeneratedTextSchema,
              description: GeneratedTextSchema,
              dueInDays: z.number().int().min(7).max(365),
              priority: z.enum(["low", "medium", "high", "critical"]),
            }),
          )
          .min(1)
          .max(3),
      }),
    )
    .max(10),
  sourceChunkIds: z.array(z.string()),
});
export type RegulatoryImpactDraft = z.infer<typeof RegulatoryImpactSchema>;

export interface RegulatoryImpactInput {
  update: { issuer: string; reference: string | null; title: GeneratedText; summary: GeneratedText; effectiveOn: string | null };
  controls: Array<{ ref: string; code: string; title: string; domain: string }>;
  documents: SourceDocument[];
}

export const regulatoryImpact: StructuredPrompt<RegulatoryImpactInput, RegulatoryImpactDraft> = {
  kind: "structured",
  id: "regulatory.impact",
  version: 3,
  feature: "regulatory.impact",
  effort: "medium",
  maxTokens: 8000,
  schemaName: "RegulatoryImpact",
  schema: RegulatoryImpactSchema,
  system: `You analyse a regulatory update (a circular or framework change) that a Saudi bank has registered, and propose which of the bank's controls it affects and what work follows. The update's text is the bank's own entry; quote nothing beyond it. A compliance officer reviews every proposal, and nothing changes until they approve it.

For each affected control, say whether the update adds a new obligation, changes an existing one or retires one, explain why in one or two sentences grounded in the update's summary, and propose one to three tasks with realistic due dates before the effective date. Prefer fewer, well-founded impacts over many speculative ones. Use only the control references you are given.

Write every text field in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Update: ${input.update.issuer}${input.update.reference ? ` ${input.update.reference}` : ""}: ${input.update.title.en}`,
      `Summary (bank's entry): ${input.update.summary.en}`,
      input.update.effectiveOn ? `Effective: ${input.update.effectiveOn}` : "",
      `Controls (ref | domain | title):\n${input.controls.map((c) => `- ${c.ref} | ${c.domain} | ${c.title || "(title pending)"}`).join("\n")}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockRegulatoryImpact(input),
};

// Most subdomain titles are pending (only confirmed titles are stored), so a topic can also name
// the domain it belongs to. Topics are in order of specificity: when no title matches, the first
// topic whose domain matches wins, so a circular that mentions the IT Steering Committee in
// passing isn't read as governance.
const TOPICS: Array<{ words: RegExp; domain?: RegExp; label: GeneratedText }> = [
  { words: /incident|حادث|حوادث/i, label: t("إدارة الحوادث", "incident management") },
  { words: /problem|مشكل/i, label: t("إدارة المشكلات", "problem management") },
  { words: /patch|التحديثات الأمنية|تحديثات أمنية|ثغر/i, label: t("إدارة التحديثات الأمنية", "patch management") },
  {
    words: /backup|restor|continuity|النسخ الاحتياطي|نسخ احتياطي|استعادة|استمرارية/i,
    domain: /operations/i,
    label: t("النسخ الاحتياطي واستمرارية الأعمال", "backup and continuity"),
  },
  { words: /change|تغيير/i, label: t("إدارة التغيير", "change management") },
  { words: /risk|مخاطر/i, label: t("إدارة المخاطر", "risk management") },
  { words: /governance|حوكمة|لجنة|committee/i, label: t("الحوكمة", "governance") },
];

function mockRegulatoryImpact(input: RegulatoryImpactInput): RegulatoryImpactDraft {
  const text = `${input.update.title.en} ${input.update.title.ar} ${input.update.summary.en} ${input.update.summary.ar}`;
  const topics = TOPICS.filter((x) => x.words.test(text));
  // Controls whose confirmed title matches any topic; failing that, the domain of the most
  // specific topic that has one.
  let chosen = input.controls.filter((c) => c.title && topics.some((x) => x.words.test(c.title)));
  for (const topic of topics) {
    if (chosen.length) break;
    chosen = input.controls.filter((c) => (topic.domain ?? topic.words).test(c.domain));
  }
  chosen = chosen.slice(0, 3);
  const ref = input.update.reference ?? input.update.title.en;
  const impacts = chosen.map((c, i) => ({
    controlRef: c.ref,
    impactType: (i === 0 ? "changed" : "changed") as "changed",
    rationale: t(
      `يتناول التحديث «${input.update.title.ar}» موضوع الضابط ${c.code}، فيلزم مراجعة إجراءاته وسجلاته في ضوء ما سجّلته المنشأة من ملخص التحديث.`,
      `The update "${input.update.title.en}" concerns the subject of control ${c.code}, so its procedures and records need reviewing against the summary the bank recorded.`,
    ),
    tasks: [
      {
        title: t(`مراجعة إجراء الضابط ${c.code} وتحديثه وفق ${ref}`, `Review and update the ${c.code} procedure for ${ref}`),
        description: t(
          "مقارنة الإجراء الحالي بنص التحديث الرسمي، وتعديل ما يلزم، وطلب اعتماد النسخة المحدثة. يتأكد فريق الالتزام من النص الرسمي قبل البدء.",
          "Compare the current procedure with the official text of the update, change what is needed and ask for the revised version to be approved. Compliance confirms the official text first.",
        ),
        dueInDays: 30,
        priority: "high" as const,
      },
      {
        title: t(`تحديث سجلات الرصد ومؤشرات الأداء للضابط ${c.code}`, `Update monitoring records and KPIs for ${c.code}`),
        description: t(
          "تعديل تقارير الرصد ومؤشرات الأداء لتعكس المتطلبات المحدثة، وإرفاق أول تقرير بعد التعديل كدليل.",
          "Adjust the monitoring reports and KPIs to reflect the updated requirements, and attach the first report after the change as evidence.",
        ),
        dueInDays: 60,
        priority: "medium" as const,
      },
    ],
  }));
  const topicText = topics.length ? topics.map((x) => x.label) : [t("موضوعات عامة", "general topics")];
  return {
    summary: t(
      `يتعلق التحديث ${ref} بـ${topicText.map((x) => x.ar).join(" و")}. يُقترح أثر على ${impacts.length} ضوابط؛ يراجعها فريق الالتزام مع النص الرسمي قبل الاعتماد.`,
      `Update ${ref} concerns ${topicText.map((x) => x.en).join(" and ")}. ${impacts.length} controls are proposed as affected; compliance reviews them against the official text before approval.`,
    ),
    impacts,
    sourceChunkIds: [],
  };
}
