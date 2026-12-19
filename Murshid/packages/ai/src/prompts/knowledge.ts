import { normalizeForSearch, searchTokens } from "@murshid/shared";
import { z } from "zod";
import { UNTRUSTED_CONTENT_RULE, type StructuredPrompt } from "./types";

// ---------------------------------------------------------------------------------------------
// Tagging: which framework controls a chunk is about. Suggestions only; an admin confirms them.

export interface TagCandidate {
  /** "SAMA-ITGF:3.3.8" */
  key: string;
  frameworkCode: string;
  code: string;
  title: string;
}

export interface TagInput {
  heading: string | null;
  sectionPath: string[];
  text: string;
  /** Controls the chunk may be tagged with. Only these keys are accepted. */
  candidates: TagCandidate[];
}

export const ChunkTagsSchema = z.object({
  controlKeys: z.array(z.string()).max(8).describe("Keys from the candidate list, most relevant first"),
});
export type ChunkTags = z.infer<typeof ChunkTagsSchema>;

export const chunkTagging: StructuredPrompt<TagInput, ChunkTags> = {
  kind: "structured",
  id: "knowledge.tag",
  version: 1,
  feature: "knowledge.tag",
  effort: "low",
  maxTokens: 4000,
  schemaName: "ChunkTags",
  schema: ChunkTagsSchema,
  system: `You classify passages from compliance documents for a Saudi bank's knowledge base. Given one passage and a list of framework controls, return the keys of the controls the passage is substantially about: it states, explains or gives evidence for that control. A passing mention is not enough. Return an empty list when none fit. Use only keys from the list. ${UNTRUSTED_CONTENT_RULE}`,
  documents: () => [],
  user: (input) =>
    [
      `<passage heading="${(input.heading ?? "").replace(/"/g, "'")}" section="${input.sectionPath.join(" › ").replace(/"/g, "'")}">\n${input.text}\n</passage>`,
      `Controls (key: title):\n${input.candidates.map((c) => `- ${c.key}: ${c.title || "(title pending)"}`).join("\n")}`,
    ].join("\n\n"),
  citedChunkIds: () => [],
  mock: (input) => ({ controlKeys: ruleTags(input) }),
};

/**
 * Rule-based tags: clause numbers that appear in the passage or its section path, and control
 * titles whose words all appear in it. Used on every chunk, and as the mock provider's answer.
 */
export function ruleTags(input: TagInput): string[] {
  const haystack = normalizeForSearch([input.sectionPath.join(" "), input.heading ?? "", input.text].join(" "));
  const tokens = new Set(searchTokens(haystack));
  const found: string[] = [];
  for (const c of input.candidates) {
    const codeHit = tokens.has(c.code);
    const titleWords = c.title ? searchTokens(normalizeForSearch(c.title)).filter((w) => w.length > 3) : [];
    const titleHit = titleWords.length >= 2 && titleWords.every((w) => tokens.has(w));
    if (codeHit || titleHit) found.push(c.key);
  }
  return found.slice(0, 8);
}

// ---------------------------------------------------------------------------------------------
// Section summaries for sources whose licence allows summaries only. The stored chunk is the
// summary; the original wording never reaches the database or the UI.

export interface SummaryInput {
  sourceTitle: string;
  heading: string | null;
  sectionPath: string[];
  text: string;
  language: "ar" | "en";
}

export const SectionSummarySchema = z.object({
  summary: z.string().min(1).describe("Your own words, in the section's language, 60 to 150 words"),
  keyPoints: z.array(z.string()).max(6),
});
export type SectionSummary = z.infer<typeof SectionSummarySchema>;

export const sectionSummary: StructuredPrompt<SummaryInput, SectionSummary> = {
  kind: "structured",
  id: "knowledge.summarize",
  version: 1,
  feature: "knowledge.summarize",
  effort: "low",
  maxTokens: 8000,
  schemaName: "SectionSummary",
  schema: SectionSummarySchema,
  system: `You summarise one section of a licensed document for a Saudi bank's internal knowledge base. The licence allows summaries but not reproduction, so write entirely in your own words: don't copy sentences or long phrases, and don't quote. Keep clause and control numbers (such as 3.3.8) exactly as they appear, since staff use them to find the original. Write in the section's language. ${UNTRUSTED_CONTENT_RULE}`,
  documents: () => [],
  user: (input) =>
    `<section source="${input.sourceTitle.replace(/"/g, "'")}" path="${input.sectionPath.join(" › ").replace(/"/g, "'")}" heading="${(input.heading ?? "").replace(/"/g, "'")}" language="${input.language}">\n${input.text}\n</section>`,
  citedChunkIds: () => [],
  mock: (input) => mockSummary(input),
};

function mockSummary(input: SummaryInput): SectionSummary {
  const codes = [...new Set(input.text.match(/\b\d+(?:\.\d+){1,3}\b/g) ?? [])].slice(0, 5);
  const words = searchTokens(normalizeForSearch(input.text)).filter((w) => w.length > 4 && !/^\d/.test(w));
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  const topics = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([w]) => w);
  const heading = input.heading ?? input.sectionPath.at(-1) ?? "";
  const summary =
    input.language === "ar"
      ? `ملخص القسم «${heading}»: يتناول موضوعات منها ${topics.join("، ") || "—"}${codes.length ? `، ويشير إلى ${codes.join("، ")}` : ""}. ملخص تجريبي آلي؛ راجع النص الأصلي المرخّص.`
      : `Summary of section "${heading}": it covers topics including ${topics.join(", ") || "—"}${codes.length ? ` and refers to ${codes.join(", ")}` : ""}. A demo summary; check the licensed original.`;
  return { summary, keyPoints: topics };
}

/**
 * Licence gate check: the longest run of consecutive words a summary shares with its original.
 * Summaries that reuse a run of `limit` words or more are rejected as reproduction.
 */
export function longestSharedRun(summary: string, original: string): number {
  const a = searchTokens(normalizeForSearch(summary));
  const b = searchTokens(normalizeForSearch(original));
  if (!a.length || !b.length) return 0;
  // Longest common substring over word arrays, O(n·m) with a rolling row.
  let best = 0;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        row[j] = prev[j - 1]! + 1;
        if (row[j]! > best) best = row[j]!;
      }
    }
    prev = row;
  }
  return best;
}

export const MAX_SHARED_WORDS = 12;
