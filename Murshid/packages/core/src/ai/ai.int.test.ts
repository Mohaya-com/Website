import type { GenerateRequest, LLMProvider, StructuredRequest } from "@murshid/ai";
import { advisorAnswer, levelSuggestion, type LevelSuggestionInput } from "@murshid/ai/prompts";
import { db, disconnectAll } from "@murshid/db";
import { uid } from "@murshid/db/testing";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { refreshContext, testActor } from "../testing";
import {
  AiFailedError,
  aiStatus,
  AiUnavailableError,
  runAnswer,
  runStructured,
  setAiProviderForTesting,
  updateAiSettings,
} from "./index";

const chunkA = uid();
const chunkB = uid();
const docs = [
  { id: chunkA, title: "Notes › 3.3.8", text: "Incidents are classified by impact. Contact Noura Al-Qahtani on 0551234567." },
  { id: chunkB, title: "Notes › 3.4.9", text: "Patches are tested before deployment." },
];

const levelInput: LevelSuggestionInput = {
  control: { frameworkCode: "SAMA-ITGF", frameworkName: "ITGF", code: "3.3.8", title: "", domain: "3.3" },
  levels: [0, 1, 2, 3],
  criteria: [{ code: "L3-KPIS", level: 3, text: "KPIs are measured." }],
  answers: [{ question: "Is it done?", level: 1, criterionCode: null, answer: "yes", note: null }],
  targetLevel: 3,
  documents: docs,
};

/** An external provider that records what it was sent and answers with a scripted structured output. */
class ScriptedProvider implements LLMProvider {
  readonly id = "anthropic" as const;
  readonly external = true;
  readonly model = "scripted-1";
  lastGenerate?: GenerateRequest;
  lastStructured?: StructuredRequest<unknown>;
  structuredOutput?: unknown;

  async generate(req: GenerateRequest) {
    this.lastGenerate = req;
    return { text: "Classified by impact [1].", citations: [{ index: 0, quote: "Incidents are classified by impact." }], usage: { inputTokens: 120, outputTokens: 30 }, model: this.model };
  }
  async generateStructured<T>(req: StructuredRequest<T>) {
    this.lastStructured = req as StructuredRequest<unknown>;
    return { data: (this.structuredOutput ?? req.mock()) as T, usage: { inputTokens: 500, outputTokens: 200 }, model: this.model };
  }
}

afterEach(() => setAiProviderForTesting(null));
afterAll(() => disconnectAll());

describe("AI gateway", () => {
  it("is unavailable while disabled, and an unconfigured external provider stays unavailable", async () => {
    const admin = await testActor({ roles: ["tenant_admin"] });
    expect(aiStatus(admin.ctx)).toMatchObject({ available: false, reason: "disabled" });
    await expect(
      runAnswer(admin.ctx, advisorAnswer, { locale: "en", question: "q", history: [], documents: [] }),
    ).rejects.toBeInstanceOf(AiUnavailableError);

    await updateAiSettings(admin.ctx, { provider: "anthropic", acknowledgeExternal: true });
    await refreshContext(admin);
    // No ANTHROPIC_API_KEY in the test environment.
    expect(aiStatus(admin.ctx)).toMatchObject({ available: false, reason: "not_configured", external: true });
  });

  it("requires a Tenant Admin acknowledgement for an external provider, and audits it", async () => {
    const admin = await testActor({ roles: ["tenant_admin"] });
    await expect(updateAiSettings(admin.ctx, { provider: "anthropic" })).rejects.toThrow(/Acknowledge/);
    const executor = await testActor({ tenantId: admin.ctx.tenantId, roles: ["task_executor"] });
    await expect(updateAiSettings(executor.ctx, { provider: "mock" })).rejects.toThrow(/ai:configure/);

    const ai = await updateAiSettings(admin.ctx, { provider: "anthropic", acknowledgeExternal: true });
    expect(ai.externalAcknowledgedById).toBe(admin.membershipId);
    const events = await db("owner").auditLog.findMany({
      where: { tenantId: admin.ctx.tenantId, action: "ai.external_acknowledged" },
    });
    expect(events).toHaveLength(1);

    // Switching to an internal provider clears the acknowledgement, so switching back asks again.
    await updateAiSettings(admin.ctx, { provider: "mock" });
    await expect(updateAiSettings(admin.ctx, { provider: "anthropic" })).rejects.toThrow(/Acknowledge/);
  });

  it("redacts personal data before an external call and logs the interaction", async () => {
    const admin = await testActor({ roles: ["tenant_admin"], name: "Noura Al-Qahtani" });
    await updateAiSettings(admin.ctx, { provider: "anthropic", acknowledgeExternal: true });
    await refreshContext(admin);
    const provider = new ScriptedProvider();
    setAiProviderForTesting(provider);

    const run = await runAnswer(admin.ctx, advisorAnswer, {
      locale: "en",
      question: "Email noura@bank.example about IBAN SA0380000000608010167519",
      history: [],
      documents: docs,
    });
    const sentQuestion = provider.lastGenerate!.messages.at(-1)!.content;
    expect(sentQuestion).toContain("[EMAIL]");
    expect(sentQuestion).toContain("[IBAN]");
    expect(provider.lastGenerate!.documents[0]!.text).toBe(
      "Incidents are classified by impact. Contact [NAME] on [PHONE].",
    );
    expect(run.grounding).toBe("knowledge_base");
    expect(run.citations).toEqual([{ chunkId: chunkA, quote: "Incidents are classified by impact." }]);

    const row = await db("owner").aiInteraction.findUniqueOrThrow({ where: { id: run.interactionId } });
    expect(row).toMatchObject({
      feature: "advisor.answer",
      promptId: "advisor.answer",
      promptVersion: advisorAnswer.version,
      outcome: "ok",
      grounding: "knowledge_base",
      redactions: 4,
      inputTokens: 120,
      membershipId: admin.membershipId,
    });
    expect(row.retrievedChunkIds.sort()).toEqual([chunkA, chunkB].sort());
    expect(row.inputHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects structured output that cites chunks it was not given", async () => {
    const admin = await testActor({ roles: ["tenant_admin"], settings: { ai: { provider: "mock" } } });
    const ok = await runStructured(admin.ctx, levelSuggestion, levelInput);
    expect(ok.data.suggestedLevel).toBe(1);

    const provider = new ScriptedProvider();
    provider.structuredOutput = { ...levelSuggestion.mock(levelInput), sourceChunkIds: [chunkA, uid()] };
    setAiProviderForTesting(provider);
    await updateAiSettings(admin.ctx, { provider: "anthropic", acknowledgeExternal: true });
    await refreshContext(admin);
    const err = await runStructured(admin.ctx, levelSuggestion, levelInput).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiFailedError);
    expect((err as AiFailedError).code).toBe("ai_invalid_output");
    const row = await db("owner").aiInteraction.findUniqueOrThrow({
      where: { id: (err as AiFailedError).interactionId },
    });
    expect(row.outcome).toBe("invalid_output");
    expect(row.error).toMatch(/not retrieved/);
    expect(row.output).toBeNull();
  });

  it("stops at the monthly token quota", async () => {
    const admin = await testActor({
      roles: ["tenant_admin"],
      settings: { ai: { provider: "mock", monthlyTokenQuota: 1000 } },
    });
    await db("owner").aiInteraction.create({
      data: {
        id: uid(),
        tenantId: admin.ctx.tenantId,
        feature: "advisor.answer",
        provider: "mock",
        model: "m",
        promptId: "advisor.answer",
        promptVersion: 1,
        inputHash: "x",
        inputTokens: 900,
        outputTokens: 200,
        latencyMs: 1,
        outcome: "ok",
      },
    });
    const err = await runStructured(admin.ctx, levelSuggestion, levelInput).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiUnavailableError);
    expect((err as AiUnavailableError).reason).toBe("quota_exceeded");
  });
});
