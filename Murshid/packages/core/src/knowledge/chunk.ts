import { detectLanguage, estimateTokens } from "@murshid/shared";
import type { Block } from "./parse";

/**
 * Structure-aware chunking (docs/ARCHITECTURE.md §10): a chunk never spans two sections, keeps
 * its section path and page range, and long sections are split at paragraph (then sentence)
 * boundaries into ~500–800-token windows with a small overlap.
 */

export interface ChunkDraft {
  ordinal: number;
  sectionPath: string[];
  heading: string | null;
  content: string;
  pageStart: number | null;
  pageEnd: number | null;
  tokenCount: number;
  language: "ar" | "en";
}

export interface ChunkOptions {
  maxTokens?: number;
  overlapTokens?: number;
}

export const SECTION_SEPARATOR = " › ";

interface Para {
  text: string;
  page: number | null;
  tokens: number;
}

function splitLong(p: Para, maxTokens: number): Para[] {
  if (p.tokens <= maxTokens) return [p];
  const sentences = p.text.match(/[^.!?؟]+[.!?؟]+["')\]]*\s*|[^.!?؟]+$/gu) ?? [p.text];
  const out: Para[] = [];
  let current = "";
  for (const s of sentences) {
    if (current && estimateTokens(current + s) > maxTokens) {
      out.push({ text: current.trim(), page: p.page, tokens: estimateTokens(current) });
      current = "";
    }
    // A single sentence longer than the window is cut by characters as a last resort.
    if (estimateTokens(s) > maxTokens) {
      const size = maxTokens * 3;
      for (let i = 0; i < s.length; i += size) out.push({ text: s.slice(i, i + size).trim(), page: p.page, tokens: estimateTokens(s.slice(i, i + size)) });
      continue;
    }
    current += s;
  }
  if (current.trim()) out.push({ text: current.trim(), page: p.page, tokens: estimateTokens(current) });
  return out;
}

/** "ar" or "en" by letter count; mixed passages go to the script with more letters. */
export function dominantLanguage(text: string): "ar" | "en" {
  const lang = detectLanguage(text);
  if (lang !== "mixed") return lang;
  const ar = text.match(/[\u0621-\u064A]/gu)?.length ?? 0;
  const latin = text.match(/[a-z]/giu)?.length ?? 0;
  return ar >= latin ? "ar" : "en";
}

export function chunkBlocks(blocks: Block[], options: ChunkOptions = {}): ChunkDraft[] {
  const maxTokens = options.maxTokens ?? 700;
  const overlapTokens = options.overlapTokens ?? 80;
  const chunks: ChunkDraft[] = [];
  const stack: Array<{ level: number; text: string }> = [];
  let paras: Para[] = [];

  const emit = (window: Para[]) => {
    const content = window.map((p) => p.text).join("\n\n");
    const pages = window.map((p) => p.page).filter((p): p is number => p != null);
    chunks.push({
      ordinal: chunks.length,
      sectionPath: stack.map((s) => s.text),
      heading: stack.at(-1)?.text ?? null,
      content,
      pageStart: pages.length ? Math.min(...pages) : null,
      pageEnd: pages.length ? Math.max(...pages) : null,
      tokenCount: estimateTokens(content),
      language: dominantLanguage(content),
    });
  };

  const flush = () => {
    const units = paras.flatMap((p) => splitLong(p, maxTokens));
    paras = [];
    let window: Para[] = [];
    let tokens = 0;
    for (const u of units) {
      if (window.length && tokens + u.tokens > maxTokens) {
        emit(window);
        // Carry the last paragraph over when it is short, so a clause split across windows keeps context.
        const last = window.at(-1)!;
        window = last.tokens <= overlapTokens ? [last] : [];
        tokens = window.reduce((s, p) => s + p.tokens, 0);
      }
      window.push(u);
      tokens += u.tokens;
    }
    if (window.length) emit(window);
  };

  for (const block of blocks) {
    if (block.kind === "heading") {
      flush();
      while (stack.length && stack.at(-1)!.level >= block.level) stack.pop();
      stack.push({ level: block.level, text: block.text });
    } else {
      paras.push({ text: block.text, page: block.page, tokens: estimateTokens(block.text) });
    }
  }
  flush();
  return chunks;
}
