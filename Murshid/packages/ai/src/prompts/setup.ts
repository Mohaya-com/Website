import { z } from "zod";
import type { SourceDocument } from "../types";
import { GeneratedTextSchema, UNTRUSTED_CONTENT_RULE, type StructuredPrompt } from "./types";

// ---------------------------------------------------------------------------------------------
// Setup wizard: suggests which control an uploaded document belongs to and what kind it is

export const CLASSIFY_CONFIDENCE = ["high", "medium", "low"] as const;

export const DocumentClassificationSchema = z.object({
  controlCode: z.string().nullable().describe("One of the control codes given, exactly as written, or null"),
  documentType: z.string().nullable().describe("One of the document types given, exactly as written, or null"),
  confidence: z.enum(CLASSIFY_CONFIDENCE),
  reason: GeneratedTextSchema.describe("One short sentence on what in the name or text led to the suggestion"),
});
export type DocumentClassification = z.infer<typeof DocumentClassificationSchema>;

export interface ClassifyControl {
  code: string;
  /** English title, or empty while the official title is pending. */
  title: string;
  /** Arabic title, or empty. */
  titleAr: string;
  domain: string;
}

export interface DocumentClassificationInput {
  fileName: string;
  /** Extracted text, already truncated; empty when nothing could be read. */
  excerpt: string;
  controls: ClassifyControl[];
  documentTypes: Array<{ key: string; en: string; ar: string }>;
}

export const documentClassification: StructuredPrompt<DocumentClassificationInput, DocumentClassification> = {
  kind: "structured",
  id: "setup.classify",
  version: 3,
  feature: "setup.classify",
  effort: "low",
  maxTokens: 800,
  schemaName: "DocumentClassification",
  schema: DocumentClassificationSchema,
  system: `You sort a Saudi bank's existing compliance documents while it sets up QuPetra. For one uploaded file you are given its name, the text read from it, the controls the bank works to and the kinds of document their maturity criteria ask for.

Suggest the one control the document mainly serves and the one kind of document it is. Use only the codes and kinds you are given; answer null for either when the file does not show it. A control code written in the file name or title is strong evidence. Say how sure you are and give the reason in one short sentence, in both Modern Standard Arabic and English with the same meaning. A person confirms every suggestion.

- ${UNTRUSTED_CONTENT_RULE}`,
  documents: () => [] as SourceDocument[],
  user: (input) =>
    [
      `Controls:\n${input.controls.map((c) => `- ${c.code}${c.title ? ` ${c.title}` : ""}${c.titleAr ? ` / ${c.titleAr}` : ""} (domain ${c.domain})`).join("\n")}`,
      `Document kinds:\n${input.documentTypes.map((d) => `- ${d.key}: ${d.en} / ${d.ar}`).join("\n")}`,
      `File name: ${input.fileName}`,
      `<file_text>\n${input.excerpt || "(no text could be read)"}\n</file_text>`,
    ].join("\n\n"),
  citedChunkIds: () => [],
  mock: (input) => classifyByRules(input),
};

const TYPE_PATTERNS: Array<{ key: string; pattern: RegExp }> = [
  { key: "approval-record", pattern: /approv|minutes|sign-?off|محضر|اعتماد/giu },
  { key: "monitoring-report", pattern: /monitor|compliance[ _-]?report|رصد|مراقبة الالتزام/giu },
  { key: "audit-report", pattern: /audit|تدقيق/giu },
  { key: "kpi-report", pattern: /\bkpis?\b|indicator|مؤشرات?/giu },
  { key: "procedure", pattern: /procedur|\bsops?\b|إجراء|إجراءات/giu },
  { key: "standard", pattern: /standard|baseline|معيار|معايير/giu },
  { key: "policy", pattern: /polic|سياسة|سياسات/giu },
];

/** Words too common in control titles to point at one control. */
const COMMON_WORDS = new Set(["management", "information", "technology", "governance", "control", "controls", "process"]);

function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 4 && !COMMON_WORDS.has(w));
}

/** "3-3-8", "3_3_8" and "3 3 8" in a file name read as 3.3.8. */
function normalizeCodes(text: string): string {
  return text.replace(/(\d+)[-_ ](?=\d)/g, "$1.");
}

function findControl(text: string, controls: readonly ClassifyControl[]): ClassifyControl | null {
  const normalized = normalizeCodes(text);
  // Longest code first, so 3.3.10 wins over 3.3.1.
  const byLength = [...controls].sort((a, b) => b.code.length - a.code.length);
  for (const c of byLength) {
    const escaped = c.code.replaceAll(".", "\\.");
    if (new RegExp(`(^|[^\\d.])${escaped}(?![\\d.]*\\d)`, "u").test(normalized)) return c;
  }
  const words = new Set(significantWords(text));
  let best: { control: ClassifyControl; hits: number } | null = null;
  for (const c of controls) {
    const titleWords = significantWords(`${c.title} ${c.titleAr}`);
    const hits = titleWords.filter((w) => [...words].some((x) => x.startsWith(w.slice(0, 6)))).length;
    if (hits > 0 && (!best || hits > best.hits)) best = { control: c, hits };
  }
  return best?.control ?? null;
}

function findType(text: string, allowed: ReadonlySet<string>, firstOnly: boolean): string | null {
  let best: { key: string; count: number; at: number } | null = null;
  for (const { key, pattern } of TYPE_PATTERNS) {
    if (!allowed.has(key)) continue;
    const matches = [...text.matchAll(pattern)];
    if (!matches.length) continue;
    const at = matches[0]!.index ?? 0;
    const count = matches.length;
    const better = !best || (firstOnly ? at < best.at : count > best.count || (count === best.count && at < best.at));
    if (better) best = { key, count, at };
  }
  return best?.key ?? null;
}

/** The mock provider's answer and the fallback when no model is available: file name first, then text. */
export function classifyByRules(input: DocumentClassificationInput): DocumentClassification {
  const allowed = new Set(input.documentTypes.map((d) => d.key));
  const name = input.fileName.replace(/\.[a-z0-9]+$/i, "");
  const nameControl = findControl(name, input.controls);
  const nameType = findType(name, allowed, true);
  const textControl = nameControl ? null : findControl(input.excerpt.slice(0, 4000), input.controls);
  const textType = nameType ? null : findType(input.excerpt.slice(0, 4000), allowed, false);
  const control = nameControl ?? textControl;
  const type = nameType ?? textType;
  const fromName = !!nameControl && !!nameType;
  const confidence = fromName ? "high" : control && type ? "medium" : "low";
  const typeLabel = input.documentTypes.find((d) => d.key === type);
  const reason =
    control && type
      ? {
          ar: `${fromName ? "اسم الملف" : "اسم الملف ونصه"} يشير إلى الضابط ${control.code} و«${typeLabel?.ar ?? type}».`,
          en: `The file ${fromName ? "name" : "name and text"} point to control ${control.code} and a ${(typeLabel?.en ?? type).toLowerCase()}.`,
        }
      : control
        ? { ar: `يشير الملف إلى الضابط ${control.code}، ولم يتضح نوع المستند.`, en: `The file points to control ${control.code}; its document type is unclear.` }
        : type
          ? { ar: `يبدو الملف «${typeLabel?.ar ?? type}»، ولم يتضح الضابط.`, en: `The file looks like a ${(typeLabel?.en ?? type).toLowerCase()}; its control is unclear.` }
          : { ar: "لم يتضح من الملف ضابطه ولا نوعه؛ اخترهما بنفسك.", en: "The file shows neither its control nor its type; choose them yourself." };
  return { controlCode: control?.code ?? null, documentType: type, confidence, reason };
}
