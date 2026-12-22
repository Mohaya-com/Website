import type {
  AnswerResult,
  GenerateRequest,
  LLMProvider,
  StructuredRequest,
  StructuredResult,
} from "../types";
import { AiInvalidOutputError } from "../types";

/** The model name the mock provider reports, so callers can tell a mock answer from a real one. */
export const MOCK_MODEL = "murshid-mock-1";

/**
 * Deterministic provider for tests, CI and offline demos. Each prompt carries its own fixture
 * (`mock`), so the whole product runs without an API key. Outputs still go through the same
 * schema validation as a real provider.
 */
export class MockProvider implements LLMProvider {
  readonly id = "mock" as const;
  readonly external = false;
  readonly model = MOCK_MODEL;

  async generate(req: GenerateRequest): Promise<AnswerResult> {
    const { text, citations } = req.mock();
    for (const c of citations) {
      if (c.index < 0 || c.index >= req.documents.length) throw new AiInvalidOutputError("Mock cited a missing document.");
    }
    return { text, citations, usage: { inputTokens: 0, outputTokens: 0 }, model: this.model };
  }

  async generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const result = req.schema.safeParse(req.mock());
    if (!result.success) throw new AiInvalidOutputError(`Mock output for ${req.schemaName} is invalid.`);
    return { data: result.data, usage: { inputTokens: 0, outputTokens: 0 }, model: this.model };
  }
}
