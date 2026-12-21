import { z } from "zod";
import type { SourceDocument } from "../types";
import { firstSentence, GeneratedTextSchema, REGULATORY_TEXT_RULE, UNTRUSTED_CONTENT_RULE, type GeneratedText, type StructuredPrompt } from "./types";
import type { ControlBrief, CriterionBrief } from "./assessment";

// ---------------------------------------------------------------------------------------------
// Evidence coach: reads a piece of evidence against what it is meant to prove

export const COACH_VERDICTS = ["likely_sufficient", "needs_work", "insufficient"] as const;

export const EvidenceCoachSchema = z.object({
  verdict: z.enum(COACH_VERDICTS).describe("Your overall view; a human reviewer decides"),
  findings: z
    .array(z.object({ severity: z.enum(["info", "warning", "problem"]), text: GeneratedTextSchema }))
    .min(1)
    .max(6),
  criteria: z
    .array(
      z.object({
        code: z.string().describe("Criterion code exactly as given"),
        status: z.enum(["covered", "partial", "missing"]),
        note: GeneratedTextSchema,
      }),
    )
    .describe("One entry per criterion you were given"),
  suggestions: z.array(GeneratedTextSchema).max(4).describe("Concrete fixes the submitter can make before submitting"),
});
export type EvidenceCoach = z.infer<typeof EvidenceCoachSchema>;

export interface EvidenceCoachInput {
  control: ControlBrief | null;
  requirement: GeneratedText | null;
  criteria: CriterionBrief[];
  evidence: {
    title: string;
    kind: string;
    fileName: string | null;
    periodStart: string | null;
    periodEnd: string | null;
    validUntil: string | null;
    /** Extracted text, already truncated. Empty when nothing could be read. */
    excerpt: string;
  };
  today: string;
}

export const evidenceCoach: StructuredPrompt<EvidenceCoachInput, EvidenceCoach> = {
  kind: "structured",
  id: "evidence.coach",
  version: 2,
  feature: "evidence.coach",
  effort: "low",
  maxTokens: 4000,
  schemaName: "EvidenceCoach",
  schema: EvidenceCoachSchema,
  system: `You help staff at a Saudi bank prepare compliance evidence before a reviewer sees it. You are given what the evidence must show (a required item and maturity criteria) and the text extracted from the evidence. Judge only from that text.

Check whether the evidence:
- shows the activity or document the requirement asks for, for the stated control;
- is approved or signed off, and names an owner;
- is dated, falls within the stated period, and is recent enough to be current;
- carries a version or revision where it is a policy, procedure or standard;
- covers each maturity criterion you are given (covered, partial or missing).

Keep findings short and specific, in both Modern Standard Arabic and English with the same meaning. Suggest fixes the submitter can make. You give advice; a human reviewer decides, so never say the evidence is approved.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: () => [] as SourceDocument[],
  user: (input) =>
    [
      input.control ? `Control: ${input.control.frameworkCode} ${input.control.code}${input.control.title ? ` ${input.control.title}` : ""}` : "Control: (not linked)",
      `Required evidence: ${input.requirement ? `${input.requirement.en} / ${input.requirement.ar}` : "(not stated)"}`,
      `Maturity criteria:\n${input.criteria.length ? input.criteria.map((c) => `- ${c.code} (level ${c.level}): ${c.text}`).join("\n") : "- (none)"}`,
      `Today: ${input.today}`,
      `Evidence: "${input.evidence.title}" (${input.evidence.kind}${input.evidence.fileName ? `, ${input.evidence.fileName}` : ""})`,
      `Period: ${input.evidence.periodStart ?? "?"} to ${input.evidence.periodEnd ?? "?"}; valid until ${input.evidence.validUntil ?? "not stated"}`,
      `<evidence_text>\n${input.evidence.excerpt || "(no text could be extracted)"}\n</evidence_text>`,
    ].join("\n\n"),
  citedChunkIds: () => [],
  mock: (input) => mockCoach(input),
};

const SIGNALS: Array<{ key: string; pattern: RegExp; missing: GeneratedText; found: GeneratedText }> = [
  {
    key: "approval",
    pattern: /approv|signed|sign-off|اعتماد|معتمد|اعتُمد|توقيع/iu,
    found: { ar: "يظهر في النص ما يدل على الاعتماد.", en: "The text shows an approval or sign-off." },
    missing: { ar: "لا يظهر في النص ما يدل على اعتماد الوثيقة أو توقيعها.", en: "Nothing in the text shows that it was approved or signed off." },
  },
  {
    key: "owner",
    pattern: /owner|prepared by|responsible|مالك|أعده|المسؤول|إعداد/iu,
    found: { ar: "النص يحدد مالكاً أو معدّاً.", en: "The text names an owner or author." },
    missing: { ar: "لا يحدد النص مالكاً أو جهة مسؤولة.", en: "The text does not name an owner or a responsible unit." },
  },
  {
    key: "version",
    pattern: /version|revision|\brev\b|\bv\d|الإصدار|النسخة|المراجعة رقم/iu,
    found: { ar: "النص يذكر رقم إصدار.", en: "The text carries a version number." },
    missing: { ar: "لا يذكر النص رقم إصدار أو مراجعة.", en: "The text has no version or revision number." },
  },
];

function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 4);
}

function mockCoach(input: EvidenceCoachInput): EvidenceCoach {
  const text = input.evidence.excerpt;
  const findings: EvidenceCoach["findings"] = [];
  if (!text.trim()) {
    findings.push({
      severity: "problem",
      text: {
        ar: "لم يُستخرج أي نص من الدليل، فلا يمكن فحص محتواه. ارفع نسخة نصية (PDF أو Word) بدلاً من صورة.",
        en: "No text could be read from this evidence, so its content cannot be checked. Upload a text PDF or Word file instead of an image.",
      },
    });
  }
  const missing = SIGNALS.filter((s) => text && !s.pattern.test(text));
  for (const s of SIGNALS) {
    if (!text) continue;
    findings.push(s.pattern.test(text) ? { severity: "info", text: s.found } : { severity: s.key === "version" ? "info" : "warning", text: s.missing });
  }
  const years = [...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  const thisYear = Number(input.today.slice(0, 4));
  const recent = years.some((y) => y >= thisYear - 1 && y <= thisYear);
  if (text) {
    findings.push(
      recent
        ? { severity: "info", text: { ar: "النص مؤرخ بتاريخ حديث.", en: "The text carries a recent date." } }
        : { severity: "warning", text: { ar: "لم يُعثر على تاريخ حديث في النص؛ تأكد أن الدليل يغطي الفترة المطلوبة.", en: "No recent date was found in the text; make sure the evidence covers the required period." } },
    );
  }
  const words = new Set(significantWords(text));
  const criteria = input.criteria.map((c) => {
    const terms = significantWords(c.text);
    const hits = terms.filter((t) => words.has(t)).length;
    const status = !text ? "missing" : hits >= Math.min(2, terms.length) ? "covered" : hits > 0 ? "partial" : "missing";
    return {
      code: c.code,
      status: status as "covered" | "partial" | "missing",
      note:
        status === "covered"
          ? { ar: "يتناول النص هذا المعيار.", en: "The text addresses this criterion." }
          : status === "partial"
            ? { ar: "يتناول النص هذا المعيار جزئياً.", en: "The text touches on this criterion only in part." }
            : { ar: "لا يتناول النص هذا المعيار.", en: "The text does not address this criterion." },
    };
  });
  const problems = findings.filter((f) => f.severity === "problem").length;
  const warnings = findings.filter((f) => f.severity === "warning").length + criteria.filter((c) => c.status === "missing").length;
  const verdict = problems ? "insufficient" : warnings > 1 ? "needs_work" : "likely_sufficient";
  const suggestions = [
    ...missing.filter((s) => s.key !== "version").map((s) => ({
      ar: `أضف إلى الوثيقة ما ينقصها: ${s.missing.ar}`,
      en: `Fix before submitting: ${s.missing.en}`,
    })),
    ...(text && !recent ? [{ ar: "أرفق نسخة محدثة أو سجلات من الفترة المطلوبة.", en: "Attach an updated copy or records from the required period." }] : []),
  ].slice(0, 4);
  if (!findings.length) findings.push({ severity: "info", text: { ar: "لا ملاحظات.", en: "No findings." } });
  return { verdict, findings: findings.slice(0, 6), criteria, suggestions };
}

// ---------------------------------------------------------------------------------------------
// In-task help: "how do I do this?"

export const TaskHelpSchema = z.object({
  steps: z.array(GeneratedTextSchema).min(2).max(8).describe("What to do, in order"),
  evidenceTips: z.array(GeneratedTextSchema).max(4).describe("What the evidence should contain to pass review"),
  example: GeneratedTextSchema.nullable().describe("A short example of a good deliverable, or null"),
  sourceChunkIds: z.array(z.string()).describe("Ids of the documents you relied on"),
});
export type TaskHelp = z.infer<typeof TaskHelpSchema>;

export interface TaskHelpInput {
  control: ControlBrief | null;
  task: GeneratedText;
  description: GeneratedText | null;
  requiredEvidence: GeneratedText[];
  criteria: CriterionBrief[];
  targetLevel: number | null;
  question: string | null;
  documents: SourceDocument[];
}

export const taskHelp: StructuredPrompt<TaskHelpInput, TaskHelp> = {
  kind: "structured",
  id: "task.help",
  version: 2,
  feature: "task.help",
  effort: "low",
  maxTokens: 4000,
  schemaName: "TaskHelp",
  schema: TaskHelpSchema,
  system: `You coach an employee of a Saudi bank through one compliance task. Explain how to do it in practical steps, what the evidence should contain so a reviewer accepts it, and, where useful, a short example of a good deliverable. Base your answer on the documents you are given where they apply and list the ones you used; otherwise give general practice and say so. Write everything in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      input.control ? `Control: ${input.control.frameworkCode} ${input.control.code}${input.control.title ? ` ${input.control.title}` : ""}` : "",
      `Task: ${input.task.en} / ${input.task.ar}`,
      input.description ? `Description: ${input.description.en || input.description.ar}` : "",
      input.targetLevel != null ? `Target maturity level: ${input.targetLevel}` : "",
      `Required evidence:\n${input.requiredEvidence.map((e) => `- ${e.en} / ${e.ar}`).join("\n") || "- (none listed)"}`,
      `Criteria:\n${input.criteria.map((c) => `- ${c.code} (level ${c.level}): ${c.text}`).join("\n") || "- (none)"}`,
      input.question ? `The employee asks: ${input.question}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockTaskHelp(input),
};

function mockTaskHelp(input: TaskHelpInput): TaskHelp {
  const code = input.control?.code ?? "";
  const doc = input.documents[0];
  const steps: GeneratedText[] = [
    {
      ar: `اقرأ متطلبات الضابط ${code} ومعايير المستوى ${input.targetLevel ?? ""} وحدد ما ينقص الوضع الحالي.`.replace(/\s+/g, " "),
      en: `Read what control ${code} requires and the level ${input.targetLevel ?? ""} criteria, and list what is missing today.`.replace(/\s+/g, " "),
    },
    { ar: "اتفق مع مالك الضابط على النطاق والمسؤوليات والموعد.", en: "Agree the scope, responsibilities and dates with the control owner." },
    ...input.requiredEvidence.slice(0, 3).map((e) => ({ ar: `جهّز: ${e.ar}`, en: `Prepare: ${e.en}` })),
    { ar: "احصل على الاعتماد الرسمي، ثم ارفع الدليل واطلب المراجعة.", en: "Get it formally approved, then upload the evidence and ask for review." },
  ];
  return {
    steps: steps.slice(0, 8),
    evidenceTips: [
      { ar: "يجب أن يكون الدليل معتمداً ومؤرخاً ويذكر المالك ورقم الإصدار.", en: "The evidence should be approved and dated, and name its owner and version." },
      { ar: "اجعل الدليل يغطي الفترة المطلوبة كاملة.", en: "Make the evidence cover the whole required period." },
    ],
    example: doc
      ? { ar: `مثال من قاعدة المعرفة: ${firstSentence(doc.text)}`, en: `From the knowledge base: ${firstSentence(doc.text)}` }
      : null,
    sourceChunkIds: doc ? [doc.id] : [],
  };
}
