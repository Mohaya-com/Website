import type { Locale } from "@murshid/shared";
import type { ChatTurn, RawCitation, SourceDocument } from "../types";
import { firstSentence, REGULATORY_TEXT_RULE, UNTRUSTED_CONTENT_RULE, type AnswerPrompt } from "./types";

export interface AdvisorInput {
  locale: Locale;
  question: string;
  /** Earlier turns of this conversation, oldest first. */
  history: ChatTurn[];
  documents: SourceDocument[];
  /** The framework or control the user opened the advisor from, e.g. "SAMA-ITGF 3.3.8". */
  focus?: string | null;
}

const ADVISOR_SYSTEM = `You are Murshid's compliance advisor. You help staff of a Saudi bank understand and meet the Saudi Central Bank (SAMA) frameworks, such as the IT Governance Framework, the Cyber Security Framework and Business Continuity Management, and the related international standards.

For every question, the bank's knowledge base is searched and the matching passages are attached as search results. They are your only source of regulatory content.

- When a passage supports a statement, cite it. Cite the passage that says it, not one that is merely on the same topic.
- When the passages don't answer the question, say so in one sentence, then give general good practice, clearly framed as general guidance and without citations. Murshid labels such answers "General guidance, not from the knowledge base".
- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}

Write in the language of the user's question: Modern Standard Arabic or English. Keep control codes such as 3.3.8 in Western digits in both languages. Lead with the direct answer, then the practical steps. Use short paragraphs, and a list only for steps or items that are genuinely parallel. Plain text only: no headings, tables or bold. You don't give legal opinions; when an interpretation carries real regulatory risk, suggest confirming it with the bank's compliance function.`;

export const advisorAnswer: AnswerPrompt<AdvisorInput> = {
  kind: "answer",
  id: "advisor.answer",
  version: 1,
  feature: "advisor.answer",
  effort: "medium",
  maxTokens: 16000,
  system: ADVISOR_SYSTEM,
  documents: (input) => input.documents,
  messages: (input) => [
    ...input.history,
    {
      role: "user",
      content: input.focus ? `(Context: the user is looking at ${input.focus}.)\n\n${input.question}` : input.question,
    },
  ],
  mock: (input) => mockGrounded(input.locale, input.documents, input.question),
};

export interface BestPracticeInput {
  locale: Locale;
  /** e.g. "SAMA-ITGF 3.3.8 IT Incident Management" */
  control: string;
  documents: SourceDocument[];
}

const BEST_PRACTICE_SYSTEM = `You are Murshid's compliance advisor. For one control of a SAMA framework, describe what a mature implementation looks like in a Saudi bank and what evidence auditors usually accept, so that a control owner knows what to build and what to keep.

Use the attached knowledge-base passages and cite each statement you take from them. Where they are silent, you may add widely recognised practice (for example from ISO/IEC 20000, ISO/IEC 27001 or ITIL), framed as general practice and without citations.

- ${REGULATORY_TEXT_RULE}
- ${UNTRUSTED_CONTENT_RULE}

Write in the requested language. Plain text in three short parts, each introduced by a line ending with a colon: what a mature implementation looks like; evidence auditors usually accept; common gaps. Keep it under 350 words.`;

export const bestPractice: AnswerPrompt<BestPracticeInput> = {
  kind: "answer",
  id: "advisor.best_practice",
  version: 1,
  feature: "advisor.best_practice",
  effort: "medium",
  maxTokens: 16000,
  system: BEST_PRACTICE_SYSTEM,
  documents: (input) => input.documents,
  messages: (input) => [
    {
      role: "user",
      content: `Control: ${input.control}\nLanguage: ${input.locale === "ar" ? "Arabic" : "English"}`,
    },
  ],
  mock: (input) => mockBestPractice(input),
};

// ---------------------------------------------------------------------------------------------
// Mock answers: deterministic text built from the retrieved passages, so the demo and tests run
// without a model. They cite real retrieved chunks, exercising the same validation as live output.

const MOCK = {
  ar: {
    grounded: "إليك ما تتضمنه قاعدة المعرفة حول سؤالك:",
    general:
      "لا تتضمن قاعدة المعرفة مقطعاً يجيب عن هذا السؤال. على سبيل الإرشاد العام: حدّد المسؤول عن الموضوع، ووثّق الإجراء المعتمد، واحتفظ بسجلات تثبت تطبيقه، وراجعه دورياً مع إدارة الالتزام.",
    closing: "يُنصح بالتحقق من التفسير مع إدارة الالتزام قبل اعتماده.",
    mature: "كيف يبدو التطبيق الناضج:",
    evidence: "الأدلة التي يقبلها المدققون عادة:",
    evidenceText: "سياسة وإجراء معتمدان، وسجلات تشغيل حديثة، وتقارير رصد دورية.",
    gaps: "الفجوات الشائعة:",
    gapsText: "إجراءات غير محدثة، وغياب مؤشرات أداء مقاسة، وأدلة لا تغطي فترة التقييم كاملة.",
  },
  en: {
    grounded: "Here is what the knowledge base says about your question:",
    general:
      "The knowledge base has no passage that answers this question. As general guidance: name an owner for the topic, document the approved procedure, keep records that show it operating, and review it periodically with the compliance function.",
    closing: "Confirm the interpretation with the compliance function before relying on it.",
    mature: "What a mature implementation looks like:",
    evidence: "Evidence auditors usually accept:",
    evidenceText: "An approved policy and procedure, recent operating records and periodic monitoring reports.",
    gaps: "Common gaps:",
    gapsText: "Outdated procedures, no measured KPIs, and evidence that doesn't cover the whole assessment period.",
  },
} as const;

function cite(documents: SourceDocument[], max: number): { lines: string[]; citations: RawCitation[] } {
  const citations: RawCitation[] = [];
  const lines = documents.slice(0, max).map((doc, index) => {
    const quote = firstSentence(doc.text);
    citations.push({ index, quote });
    const complete = /[.!؟?]$/u.test(quote) || quote.length === doc.text.trim().length;
    return `- ${quote}${complete ? "" : "…"} [${citations.length}]`;
  });
  return { lines, citations };
}

function mockGrounded(locale: Locale, documents: SourceDocument[], question: string) {
  // Answer in the question's language; fall back to the interface language.
  const lang = /[\u0600-\u06FF]/u.test(question) ? "ar" : /[A-Za-z]/.test(question) ? "en" : locale;
  const t = MOCK[lang];
  if (documents.length === 0) return { text: t.general, citations: [] };
  const { lines, citations } = cite(documents, 3);
  return { text: [t.grounded, ...lines, t.closing].join("\n"), citations };
}

function mockBestPractice(input: BestPracticeInput) {
  const t = MOCK[input.locale];
  const { lines, citations } = cite(input.documents, 3);
  const mature = lines.length ? lines : [`- ${t.general}`];
  return {
    text: [t.mature, ...mature, "", t.evidence, `- ${t.evidenceText}`, "", t.gaps, `- ${t.gapsText}`].join("\n"),
    citations,
  };
}
