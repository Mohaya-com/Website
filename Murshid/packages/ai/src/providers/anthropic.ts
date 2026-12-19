import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  AiInvalidOutputError,
  AiRefusedError,
  type AnswerResult,
  type GenerateRequest,
  type LLMProvider,
  type RawCitation,
  type StructuredRequest,
  type StructuredResult,
} from "../types";

export interface AnthropicOptions {
  apiKey: string;
  model: string;
  baseURL?: string;
}

/**
 * On a safety decline the API re-runs the request on a fallback model it chooses by refusal
 * category, inside the same call. If the chain still declines, stop_reason is "refusal".
 */
function fallback() {
  return { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
}

function usage(message: Anthropic.Beta.BetaMessage) {
  return { inputTokens: message.usage.input_tokens, outputTokens: message.usage.output_tokens };
}

function checkStop(message: Anthropic.Beta.BetaMessage): void {
  if (message.stop_reason === "refusal") throw new AiRefusedError(message.stop_details?.category ?? null);
  if (message.stop_reason === "max_tokens") throw new AiInvalidOutputError("The answer was cut off at the token limit.");
}

/** Claude through the official SDK (docs/ARCHITECTURE.md §10). */
export class AnthropicProvider implements LLMProvider {
  readonly id = "anthropic" as const;
  readonly external = true;
  readonly model: string;
  private readonly client: Anthropic;

  constructor(options: AnthropicOptions) {
    this.model = options.model;
    this.client = new Anthropic({ apiKey: options.apiKey, baseURL: options.baseURL });
  }

  /**
   * Grounded answer with native citations: each retrieved chunk is a search_result block, so a
   * citation's search_result_index maps back to `req.documents`.
   */
  async generate(req: GenerateRequest): Promise<AnswerResult> {
    const history = req.messages.slice(0, -1);
    const question = req.messages.at(-1);
    if (!question || question.role !== "user") throw new Error("The last message must be the user's question.");
    const messages: Anthropic.Beta.BetaMessageParam[] = [
      ...history.map((t) => ({ role: t.role, content: t.content })),
      {
        role: "user",
        content: [
          ...req.documents.map((d) => ({
            type: "search_result" as const,
            source: `murshid:chunk:${d.id}`,
            title: d.title,
            content: [{ type: "text" as const, text: d.text }],
            citations: { enabled: true },
          })),
          { type: "text" as const, text: question.content },
        ],
      },
    ];
    const message = await this.client.beta.messages
      .stream({
        model: this.model,
        max_tokens: req.maxTokens ?? 32000,
        system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
        messages,
        output_config: { effort: req.effort },
        ...fallback(),
      })
      .finalMessage();
    checkStop(message);

    let text = "";
    const citations: RawCitation[] = [];
    for (const block of message.content) {
      if (block.type !== "text") continue;
      text += block.text;
      const marks: number[] = [];
      for (const c of block.citations ?? []) {
        if (c.type !== "search_result_location") continue;
        let n = citations.findIndex((x) => x.index === c.search_result_index && x.quote === c.cited_text);
        if (n < 0) n = citations.push({ index: c.search_result_index, quote: c.cited_text }) - 1;
        if (!marks.includes(n + 1)) marks.push(n + 1);
      }
      text += marks.map((m) => `[${m}]`).join("");
    }
    return { text: text.trim(), citations, usage: usage(message), model: message.model };
  }

  /**
   * Structured output, validated against the Zod schema. The API does not allow citations and
   * structured outputs together, so schemas carry chunk ids that the caller validates.
   */
  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const context = req.documents.length
      ? `<documents>\n${req.documents
          .map((d) => `<document id="${d.id}" title="${escapeAttr(d.title)}">\n${d.text}\n</document>`)
          .join("\n")}\n</documents>\n\n`
      : "";
    let message;
    try {
      message = await this.client.beta.messages
        .stream({
          model: this.model,
          max_tokens: req.maxTokens ?? 64000,
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: `${context}${req.user}` }],
          output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
          ...fallback(),
        })
        .finalMessage();
    } catch (err) {
      // The SDK validates parsed output against the schema and throws a plain AnthropicError
      // when it doesn't fit; API failures (APIError) pass through unchanged.
      if (err instanceof Anthropic.AnthropicError && !(err instanceof Anthropic.APIError))
        throw new AiInvalidOutputError(`The answer did not match ${req.schemaName}: ${err.message}`);
      throw err;
    }
    checkStop(message);
    if (message.parsed_output == null) throw new AiInvalidOutputError("The answer did not match the expected format.");
    return { data: message.parsed_output as T, usage: usage(message), model: message.model };
  }
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
