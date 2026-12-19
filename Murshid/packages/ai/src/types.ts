import type { z } from "zod";

/** docs/ARCHITECTURE.md §10. Effort is set per feature: lower for tagging, higher for roadmaps. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export type ProviderId = "anthropic" | "openai-compatible" | "mock";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * A retrieved knowledge-base chunk passed to the model. Its text is untrusted data, kept apart
 * from instructions; the model may only cite it.
 */
export interface SourceDocument {
  /** KnowledgeChunk id. */
  id: string;
  /** e.g. "SAMA ITGF › 3.3 › 3.3.8" */
  title: string;
  text: string;
}

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
}

/** A citation of document `index` (0-based position in the request's documents). */
export interface RawCitation {
  index: number;
  quote: string;
}

export interface AnswerResult {
  /** Answer text with citation markers [1], [2] … referring to `citations[n-1]`. */
  text: string;
  citations: RawCitation[];
  usage: Usage;
  model: string;
}

export interface GenerateRequest {
  system: string;
  /** Earlier turns, oldest first; the last entry is the user's question. */
  messages: ChatTurn[];
  documents: SourceDocument[];
  effort: Effort;
  maxTokens?: number;
  /** Deterministic answer used by the mock provider (fixtures live with the prompt). */
  mock: () => Omit<AnswerResult, "usage" | "model">;
}

export interface StructuredRequest<T> {
  system: string;
  user: string;
  documents: SourceDocument[];
  schema: z.ZodType<T>;
  schemaName: string;
  effort: Effort;
  maxTokens?: number;
  mock: () => T;
}

export interface StructuredResult<T> {
  data: T;
  usage: Usage;
  model: string;
}

export interface LLMProvider {
  readonly id: ProviderId;
  /** Whether the provider sends data outside the deployment. */
  readonly external: boolean;
  readonly model: string;
  generate(req: GenerateRequest): Promise<AnswerResult>;
  generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
}

export interface EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[], kind: "query" | "document"): Promise<number[][]>;
}

/** The provider declined the request (safety refusal, after any fallback). */
export class AiRefusedError extends Error {
  constructor(readonly category: string | null) {
    super(`The AI provider declined the request${category ? ` (${category})` : ""}.`);
    this.name = "AiRefusedError";
  }
}

/** The provider answered with something that does not fit the expected shape. */
export class AiInvalidOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiInvalidOutputError";
  }
}

/** The vector column is vector(1024); every embedding provider must match it. */
export const EMBEDDING_DIMENSIONS = 1024;
