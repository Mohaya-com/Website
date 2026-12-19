import { normalizeForSearch, searchTokens } from "@murshid/shared";
import { EMBEDDING_DIMENSIONS, type EmbeddingProvider } from "../types";

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Function words carry no topic; without this, any two English texts look alike. */
const STOPWORDS = new Set(
  (
    "a an and are as at be been but by can do does for from has have how i in into is it its of on or our should " +
    "shall that the their them there these this those to was we were what when where which who why will with you your " +
    "في من على إلى الى عن مع هل ما ماذا كيف متى أين اين هذا هذه ذلك تلك التي الذي الذين أن ان إن او أو ثم قد كل بين عند لدى يجب"
  )
    .split(" ")
    .map((w) => normalizeForSearch(w)),
);

/** Strips the Arabic definite article and a few common affixes so related forms share features. */
function stem(token: string): string {
  if (/^[a-z]+$/.test(token)) return token.length > 4 ? token.replace(/(ing|ed|es|s)$/, "") : token;
  let t = token;
  for (const prefix of ["وال", "بال", "كال", "فال", "لل", "ال"]) {
    if (t.startsWith(prefix) && t.length - prefix.length >= 3) {
      t = t.slice(prefix.length);
      break;
    }
  }
  for (const suffix of ["ات", "ون", "ين", "ها", "ه"]) {
    if (t.endsWith(suffix) && t.length - suffix.length >= 3) {
      t = t.slice(0, -suffix.length);
      break;
    }
  }
  return t;
}

/**
 * Deterministic feature-hashing embedder: words (stemmed) and character trigrams hashed into
 * 1024 signed buckets, L2-normalized. It captures lexical overlap only, which is enough for
 * tests, CI and the offline demo; production uses a multilingual model (BGE-M3 or similar).
 */
export class HashEmbedder implements EmbeddingProvider {
  readonly id = "hash";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vector(t));
  }

  vector(text: string): number[] {
    const v = new Array<number>(this.dimensions).fill(0);
    const add = (feature: string, weight: number) => {
      const h = fnv1a(feature);
      v[h % this.dimensions]! += (h & 0x80000000 ? -1 : 1) * weight;
    };
    for (const token of searchTokens(normalizeForSearch(text))) {
      if (STOPWORDS.has(token)) continue;
      const s = stem(token);
      add(`w:${s}`, 1);
      const padded = `#${s}#`;
      for (let i = 0; i + 3 <= padded.length; i++) add(`c:${padded.slice(i, i + 3)}`, 0.3);
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  }
}

export interface OpenAiCompatibleEmbeddingOptions {
  /** e.g. http://embeddings.internal:8080/v1 (Hugging Face TEI or Ollama). */
  baseURL: string;
  model: string;
  apiKey?: string;
}

/** A self-hosted multilingual embedding model behind the OpenAI-compatible /embeddings route. */
export class OpenAiCompatibleEmbedder implements EmbeddingProvider {
  readonly id = "openai-compatible";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  constructor(private readonly options: OpenAiCompatibleEmbeddingOptions) {}

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch(`${this.options.baseURL.replace(/\/$/, "")}/embeddings`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.options.apiKey ? { authorization: `Bearer ${this.options.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: this.options.model, input: texts }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`Embedding server returned ${res.status}`);
    const body = (await res.json()) as { data: Array<{ embedding: number[]; index: number }> };
    const out = [...body.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (out.some((e) => e.length !== this.dimensions)) {
      throw new Error(`Embedding model must return ${this.dimensions} dimensions (the vector column size).`);
    }
    return out;
  }
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i]! * b[i]!;
  return dot;
}
