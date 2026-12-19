import { z } from "zod";
import {
  AiInvalidOutputError,
  type AnswerResult,
  type GenerateRequest,
  type LLMProvider,
  type RawCitation,
  type StructuredRequest,
  type StructuredResult,
} from "../types";

export interface OpenAiCompatibleOptions {
  /** e.g. http://llm.internal:8000/v1 (vLLM, TGI or Ollama). */
  baseURL: string;
  model: string;
  apiKey?: string;
  timeoutMs?: number;
}

interface ChatResponse {
  model?: string;
  choices: Array<{ message: { content: string | null }; finish_reason?: string }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

const CITE_INSTRUCTION =
  "Cite the documents you rely on with their number in square brackets, for example [1] or [2][3], " +
  "right after the sentence that uses them. Cite only document numbers that exist.";

/**
 * Self-hosted, in-deployment inference over the OpenAI-compatible HTTP interface. These servers
 * have no native citations, so the model cites document numbers and the server validates them.
 */
export class OpenAiCompatibleProvider implements LLMProvider {
  readonly id = "openai-compatible" as const;
  readonly external = false;
  readonly model: string;

  constructor(private readonly options: OpenAiCompatibleOptions) {
    this.model = options.model;
  }

  private async chat(body: Record<string, unknown>): Promise<ChatResponse> {
    const res = await fetch(`${this.options.baseURL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(this.options.apiKey ? { authorization: `Bearer ${this.options.apiKey}` } : {}),
      },
      body: JSON.stringify({ model: this.model, ...body }),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? 300_000),
    });
    if (!res.ok) throw new Error(`Inference server returned ${res.status}`);
    return (await res.json()) as ChatResponse;
  }

  async generate(req: GenerateRequest): Promise<AnswerResult> {
    const docs = req.documents
      .map((d, i) => `<document number="${i + 1}" title="${d.title.replace(/"/g, "'")}">\n${d.text}\n</document>`)
      .join("\n");
    const messages = req.messages.map((t, i) =>
      i === req.messages.length - 1 && docs ? { role: t.role, content: `<documents>\n${docs}\n</documents>\n\n${t.content}` } : t,
    );
    const res = await this.chat({
      messages: [{ role: "system", content: `${req.system}\n\n${CITE_INSTRUCTION}` }, ...messages],
      max_tokens: req.maxTokens ?? 4000,
    });
    const raw = res.choices[0]?.message.content ?? "";
    const { text, citations } = renumberCitations(raw, req.documents.length);
    return {
      text,
      citations,
      usage: { inputTokens: res.usage?.prompt_tokens ?? null, outputTokens: res.usage?.completion_tokens ?? null },
      model: res.model ?? this.model,
    };
  }

  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const docs = req.documents.map((d) => `<document id="${d.id}">\n${d.text}\n</document>`).join("\n");
    const res = await this.chat({
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: docs ? `<documents>\n${docs}\n</documents>\n\n${req.user}` : req.user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: req.schemaName, schema: z.toJSONSchema(req.schema), strict: true },
      },
      max_tokens: req.maxTokens ?? 8000,
    });
    const raw = res.choices[0]?.message.content ?? "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new AiInvalidOutputError("The answer was not valid JSON.");
    }
    const result = req.schema.safeParse(parsed);
    if (!result.success) throw new AiInvalidOutputError("The answer did not match the expected format.");
    return {
      data: result.data,
      usage: { inputTokens: res.usage?.prompt_tokens ?? null, outputTokens: res.usage?.completion_tokens ?? null },
      model: res.model ?? this.model,
    };
  }
}

/**
 * Maps the model's [n] document markers to citations, dropping numbers outside 1..documentCount
 * and renumbering in order of first use. Exported for tests and the mock provider.
 */
export function renumberCitations(raw: string, documentCount: number): { text: string; citations: RawCitation[] } {
  const order: number[] = [];
  const text = raw.replace(/( ?)\[(\d{1,3})\]/g, (_m, space: string, n: string) => {
    const doc = Number(n) - 1;
    if (doc < 0 || doc >= documentCount) return "";
    let pos = order.indexOf(doc);
    if (pos < 0) pos = order.push(doc) - 1;
    return `${space}[${pos + 1}]`;
  });
  return { text: text.replace(/[ \t]+\n/g, "\n").trim(), citations: order.map((index) => ({ index, quote: "" })) };
}
