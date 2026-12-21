import { z } from "zod";
import type { SourceDocument } from "../types";
import {
  GeneratedTextSchema,
  REGULATORY_TEXT_RULE,
  UNTRUSTED_CONTENT_RULE,
  type GeneratedText,
  type StructuredPrompt,
} from "./types";

export interface ControlBrief {
  /** e.g. "SAMA-ITGF" */
  frameworkCode: string;
  frameworkName: string;
  code: string;
  /** May be empty while the official title is pending. */
  title: string;
  domain: string;
}

export interface CriterionBrief {
  code: string;
  level: number;
  /** English text (or the only text there is). */
  text: string;
  /** Arabic text, when the framework has it. */
  textAr?: string;
}

function describeControl(c: ControlBrief): string {
  return `${c.frameworkName} (${c.frameworkCode}), domain ${c.domain}, control ${c.code}${c.title ? ` ${c.title}` : " (official title pending)"}`;
}

function describeCriteria(criteria: CriterionBrief[]): string {
  return criteria.length
    ? criteria.map((c) => `- Level ${c.level}, ${c.code}: ${c.text}${c.textAr ? ` / ${c.textAr}` : ""}`).join("\n")
    : "- (no level criteria recorded for this framework)";
}

// ---------------------------------------------------------------------------------------------
// Diagnostic questions

export const ANSWER_TYPES = ["yes_no", "yes_partial_no", "text"] as const;

export const AssessmentQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        key: z.string().describe("Stable snake_case identifier, unique within this control, e.g. procedure_approved"),
        level: z.number().int().min(1).max(5).describe("Maturity level the question tests"),
        criterionCode: z.string().nullable().describe("Code of the level criterion it tests, or null"),
        answerType: z.enum(ANSWER_TYPES),
        text: GeneratedTextSchema,
        evidenceHint: GeneratedTextSchema.describe("What document or record would show the answer"),
      }),
    )
    .min(3)
    .max(12),
  sourceChunkIds: z.array(z.string()).describe("Ids of the documents you relied on"),
});
export type AssessmentQuestions = z.infer<typeof AssessmentQuestionsSchema>;

export interface QuestionsInput {
  control: ControlBrief;
  criteria: CriterionBrief[];
  levels: number[];
  documents: SourceDocument[];
}

export const assessmentQuestions: StructuredPrompt<QuestionsInput, AssessmentQuestions> = {
  kind: "structured",
  id: "assessment.questions",
  version: 3,
  feature: "assessment.questions",
  effort: "medium",
  maxTokens: 16000,
  schemaName: "AssessmentQuestions",
  schema: AssessmentQuestionsSchema,
  system: `You write diagnostic questions for a maturity assessment of one control in a Saudi bank. An assessor asks them of the control owner, and the answers are later used to suggest a maturity level, so each question should be answerable from facts and records, not opinions.

Write 5 to 10 questions. Cover each level criterion you are given, starting from the lowest level, and add a question per level only where the criteria leave a gap. Prefer questions whose answer can be checked against a document or record, and say in evidenceHint what that record is. Write every question in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}

List in sourceChunkIds only the ids of the documents you actually relied on.`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Control: ${describeControl(input.control)}`,
      `Maturity levels: ${input.levels.join(", ")}`,
      `Level criteria:\n${describeCriteria(input.criteria)}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockQuestions(input),
};

const GENERIC_QUESTIONS: Array<{
  key: string;
  level: number;
  text: GeneratedText;
  evidenceHint: GeneratedText;
}> = [
  {
    key: "activity_performed",
    level: 1,
    text: {
      ar: "هل يُنفَّذ هذا النشاط فعلياً، ولو بشكل غير رسمي؟",
      en: "Is this activity actually performed, even informally?",
    },
    evidenceHint: { ar: "أمثلة من سجلات التشغيل.", en: "Examples from operating records." },
  },
  {
    key: "owner_assigned",
    level: 2,
    text: {
      ar: "هل هناك مالك محدد لهذا الضابط وفريق يعرف دوره فيه؟",
      en: "Is there a named owner for this control and a team that knows its role?",
    },
    evidenceHint: { ar: "مصفوفة المسؤوليات (RACI) أو قرار تكليف.", en: "A RACI matrix or an assignment decision." },
  },
];

function mockQuestions(input: QuestionsInput): AssessmentQuestions {
  const fromCriteria = input.criteria.slice(0, 8).map((c) => ({
    key: c.code.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
    level: c.level,
    criterionCode: c.code,
    answerType: "yes_partial_no" as const,
    text: {
      ar: `إلى أي حد ينطبق ما يلي على الضابط ${input.control.code}: ${c.textAr || c.text}`,
      en: `To what extent does this apply to control ${input.control.code}: ${c.text}`,
    },
    evidenceHint: {
      ar: "وثيقة معتمدة أو سجل يثبت ذلك خلال فترة التقييم.",
      en: "An approved document or a record that shows it during the assessment period.",
    },
  }));
  const generic = GENERIC_QUESTIONS.map((q) => ({
    ...q,
    criterionCode: null,
    answerType: "yes_no" as const,
  }));
  const questions: AssessmentQuestions["questions"] = [...generic, ...fromCriteria];
  while (questions.length < 3)
    questions.push({
      key: `evidence_${questions.length}`,
      level: 2,
      criterionCode: null,
      answerType: "text",
      text: { ar: "ما الأدلة المتوفرة لهذا الضابط؟", en: "What evidence is available for this control?" },
      evidenceHint: { ar: "قائمة بالمستندات والسجلات.", en: "A list of documents and records." },
    });
  return { questions, sourceChunkIds: input.documents.slice(0, 2).map((d) => d.id) };
}

// ---------------------------------------------------------------------------------------------
// Level suggestion

export const LevelSuggestionSchema = z.object({
  suggestedLevel: z.number().int().min(0).max(5),
  confidence: z.enum(["low", "medium", "high"]),
  rationale: GeneratedTextSchema.describe("Two to four sentences tying the level to the answers"),
  criteria: z.array(
    z.object({
      code: z.string(),
      result: z.enum(["met", "partial", "not_met"]),
      note: GeneratedTextSchema,
    }),
  ),
  gaps: z
    .array(
      z.object({
        text: GeneratedTextSchema.describe("One concrete gap to close to reach the next level"),
        criterionCode: z.string().nullable(),
      }),
    )
    .max(8),
  sourceChunkIds: z.array(z.string()),
});
export type LevelSuggestion = z.infer<typeof LevelSuggestionSchema>;

export interface AnswerBrief {
  question: string;
  level: number;
  criterionCode: string | null;
  /** yes, partial, no, unknown, or free text. */
  answer: string;
  note: string | null;
}

export interface LevelSuggestionInput {
  control: ControlBrief;
  levels: number[];
  criteria: CriterionBrief[];
  answers: AnswerBrief[];
  targetLevel: number | null;
  documents: SourceDocument[];
}

export const levelSuggestion: StructuredPrompt<LevelSuggestionInput, LevelSuggestion> = {
  kind: "structured",
  id: "assessment.suggest_level",
  version: 3,
  feature: "assessment.suggest_level",
  effort: "high",
  maxTokens: 32000,
  schemaName: "LevelSuggestion",
  schema: LevelSuggestionSchema,
  system: `You help an assessor at a Saudi bank decide the maturity level of one control. You suggest; a named assessor confirms or changes the level, so make your reasoning easy to check.

Levels are cumulative: a control is at level N only when every criterion of levels 1 to N is met. A criterion answered "partial" is not met. Base the level on the answers and on the attached documents (policies, procedures and records the bank uploaded, and knowledge-base passages); don't assume anything that isn't stated. If the answers are incomplete, suggest the level they support and set confidence to low.

Give one result per criterion you were given. List the gaps that stand between the suggested level and the next one, most important first, as concrete actions. Write rationale, notes and gaps in both Modern Standard Arabic and English with the same meaning.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}

List in sourceChunkIds only the ids of the documents you actually relied on.`,
  documents: (input) => input.documents,
  user: (input) =>
    [
      `Control: ${describeControl(input.control)}`,
      `Maturity levels: ${input.levels.join(", ")}${input.targetLevel != null ? `; the bank's target is level ${input.targetLevel}` : ""}`,
      `Level criteria:\n${describeCriteria(input.criteria)}`,
      `Answers:\n${
        input.answers.length
          ? input.answers
              .map(
                (a) =>
                  `- [level ${a.level}${a.criterionCode ? `, ${a.criterionCode}` : ""}] ${a.question}\n  Answer: ${a.answer}${a.note ? `\n  Note: ${a.note}` : ""}`,
              )
              .join("\n")
          : "- (no answers yet)"
      }`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  citedChunkIds: (o) => o.sourceChunkIds,
  mock: (input) => mockLevel(input),
};

const POSITIVE = new Set(["yes", "met", "نعم"]);
const PARTIAL = new Set(["partial", "partly", "جزئياً", "جزئيا"]);

function mockLevel(input: LevelSuggestionInput): LevelSuggestion {
  const ratingOf = (answer: string): "met" | "partial" | "not_met" => {
    const a = answer.trim().toLowerCase();
    if (POSITIVE.has(a)) return "met";
    if (PARTIAL.has(a)) return "partial";
    return "not_met";
  };
  // Cumulative: the highest level whose questions (and every lower level's) are all "yes".
  const levels = [...new Set(input.answers.map((a) => a.level))].sort((x, y) => x - y);
  let level = 0;
  for (const l of levels) {
    const atLevel = input.answers.filter((a) => a.level === l);
    if (l !== level + 1 || !atLevel.every((a) => ratingOf(a.answer) === "met")) break;
    level = l;
  }
  const criteria = input.criteria.map((c) => {
    const answers = input.answers.filter((a) => a.criterionCode === c.code);
    const results = answers.map((a) => ratingOf(a.answer));
    const result: "met" | "partial" | "not_met" =
      results.length && results.every((r) => r === "met")
        ? "met"
        : results.some((r) => r !== "not_met")
          ? "partial"
          : "not_met";
    return {
      code: c.code,
      result,
      note:
        result === "met"
          ? { ar: "الإجابات تؤكد استيفاء المعيار.", en: "The answers confirm the criterion is met." }
          : { ar: "الإجابات لا تؤكد استيفاء المعيار بالكامل.", en: "The answers don't fully confirm the criterion." },
    };
  });
  const gaps = input.criteria
    .filter((c) => c.level === level + 1)
    .filter((c) => criteria.find((r) => r.code === c.code)?.result !== "met")
    .slice(0, 8)
    .map((c) => ({
      text: { ar: `استيفاء المعيار: ${c.textAr || c.text}`, en: `Meet the criterion: ${c.text}` },
      criterionCode: c.code,
    }));
  const answered = input.answers.filter((a) => a.answer.trim() && a.answer !== "unknown").length;
  return {
    suggestedLevel: level,
    confidence: answered >= Math.max(3, input.answers.length) ? "medium" : "low",
    rationale: {
      ar: `تدعم الإجابات المستوى ${level}${gaps.length ? `، ويلزم سد ${gaps.length} فجوة للوصول إلى المستوى ${level + 1}` : ""}. اقتراح آلي تجريبي يحتاج إلى تأكيد المقيّم.`,
      en: `The answers support level ${level}${gaps.length ? `; ${gaps.length} gap(s) stand between it and level ${level + 1}` : ""}. A demo suggestion that needs the assessor's confirmation.`,
    },
    criteria,
    gaps,
    sourceChunkIds: input.documents.slice(0, 2).map((d) => d.id),
  };
}
