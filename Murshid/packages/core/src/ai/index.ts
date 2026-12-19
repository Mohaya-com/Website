import { createHash } from "node:crypto";
import {
  AiInvalidOutputError,
  AiRefusedError,
  AnthropicProvider,
  HashEmbedder,
  MockProvider,
  OpenAiCompatibleEmbedder,
  OpenAiCompatibleProvider,
  redact,
  type AnswerResult,
  type ChatTurn,
  type EmbeddingProvider,
  type LLMProvider,
  type SourceDocument,
} from "@murshid/ai";
import type { AnswerPrompt, StructuredPrompt } from "@murshid/ai/prompts";
import type { Prisma, Tx } from "@murshid/db";
import {
  AI_PROVIDERS,
  EXTERNAL_AI_PROVIDERS,
  newId,
  parseTenantSettings,
  type AiProviderSetting,
  type LocalizedText,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { config } from "../config";
import { audit, requirePermission, withContext, type RequestContext } from "../context";
import { AppError, ValidationError } from "../errors";
import { logger } from "../logger";

/**
 * AI gateway (docs/ARCHITECTURE.md §10). Every model call in Murshid goes through here: it
 * resolves the tenant's provider, enforces the external-provider acknowledgement and the
 * monthly quota, redacts personal data before external calls, validates cited chunk ids and
 * records an AiInteraction. Model calls run outside database transactions.
 */

export type AiUnavailableReason =
  | "disabled"
  | "not_configured"
  | "needs_acknowledgement"
  | "mock_not_allowed"
  | "quota_exceeded";

const UNAVAILABLE_TEXT: Record<AiUnavailableReason, LocalizedText> = {
  disabled: { ar: "ميزات الذكاء الاصطناعي معطلة لهذه المنشأة.", en: "AI features are turned off for this tenant." },
  not_configured: {
    ar: "مزوّد الذكاء الاصطناعي المختار غير مهيأ على هذا الخادم.",
    en: "The selected AI provider isn't configured on this server.",
  },
  needs_acknowledgement: {
    ar: "يلزم إقرار مسؤول المنشأة بخروج البيانات إلى مزوّد خارجي.",
    en: "A Tenant Admin must acknowledge that data leaves the deployment.",
  },
  mock_not_allowed: {
    ar: "المزوّد التجريبي متاح للمنشآت التجريبية فقط.",
    en: "The demo provider is only available to demo tenants.",
  },
  quota_exceeded: {
    ar: "تم استهلاك الحصة الشهرية للذكاء الاصطناعي.",
    en: "This month's AI quota has been used up.",
  },
};

export function aiUnavailableText(reason: AiUnavailableReason): LocalizedText {
  return UNAVAILABLE_TEXT[reason];
}

export class AiUnavailableError extends AppError {
  constructor(readonly reason: AiUnavailableReason) {
    super("ai_unavailable", 409, `AI unavailable: ${reason}`, {
      details: { reason },
      localized: UNAVAILABLE_TEXT[reason],
    });
  }
}

export class AiFailedError extends AppError {
  constructor(code: "ai_refused" | "ai_invalid_output" | "ai_error", message: string, readonly interactionId: string) {
    const localized: LocalizedText =
      code === "ai_refused"
        ? { ar: "رفض نموذج الذكاء الاصطناعي هذا الطلب.", en: "The AI model declined this request." }
        : code === "ai_invalid_output"
          ? {
              ar: "أعاد النموذج نتيجة غير صالحة ولم تُحفظ. حاول مرة أخرى.",
              en: "The model returned an invalid result, which was discarded. Try again.",
            }
          : { ar: "تعذر الاتصال بمزوّد الذكاء الاصطناعي.", en: "The AI provider could not be reached." };
    super(code, code === "ai_refused" ? 422 : 502, message, { details: { interactionId }, localized });
  }
}

// ---------------------------------------------------------------------------------------------
// Provider resolution

export interface AiStatus {
  available: boolean;
  provider: AiProviderSetting;
  model: string | null;
  /** Data leaves the deployment. */
  external: boolean;
  reason: AiUnavailableReason | null;
}

let testProvider: LLMProvider | null = null;

/** Integration tests swap in a scripted provider; it applies whenever the tenant has AI on. */
export function setAiProviderForTesting(provider: LLMProvider | null): void {
  testProvider = provider;
}

const providerCache = new Map<string, LLMProvider>();

function buildProvider(setting: AiProviderSetting, settings: TenantSettings): LLMProvider | null {
  const cfg = config();
  switch (setting) {
    case "anthropic": {
      if (!cfg.ANTHROPIC_API_KEY) return null;
      const model = settings.ai.model ?? cfg.ANTHROPIC_MODEL;
      const key = `anthropic:${model}`;
      if (!providerCache.has(key))
        providerCache.set(
          key,
          new AnthropicProvider({ apiKey: cfg.ANTHROPIC_API_KEY, model, baseURL: cfg.ANTHROPIC_BASE_URL }),
        );
      return providerCache.get(key)!;
    }
    case "openai-compatible": {
      const model = settings.ai.model ?? cfg.OPENAI_COMPAT_MODEL;
      if (!cfg.OPENAI_COMPAT_BASE_URL || !model) return null;
      const key = `openai-compatible:${model}`;
      if (!providerCache.has(key))
        providerCache.set(
          key,
          new OpenAiCompatibleProvider({ baseURL: cfg.OPENAI_COMPAT_BASE_URL, model, apiKey: cfg.OPENAI_COMPAT_API_KEY }),
        );
      return providerCache.get(key)!;
    }
    case "mock":
      if (!providerCache.has("mock")) providerCache.set("mock", new MockProvider());
      return providerCache.get("mock")!;
    case "disabled":
      return null;
  }
}

function mockAllowed(settings: TenantSettings): boolean {
  return config().NODE_ENV !== "production" || settings.isDemo;
}

export function aiStatusFor(settings: TenantSettings): AiStatus & { instance: LLMProvider | null } {
  const setting = settings.ai.provider;
  const external = EXTERNAL_AI_PROVIDERS.includes(setting);
  const base = { provider: setting, external };
  if (setting === "disabled") return { ...base, available: false, model: null, reason: "disabled", instance: null };
  if (setting === "mock" && !mockAllowed(settings))
    return { ...base, available: false, model: null, reason: "mock_not_allowed", instance: null };
  const instance = testProvider ?? buildProvider(setting, settings);
  if (!instance) return { ...base, available: false, model: null, reason: "not_configured", instance: null };
  if ((external || instance.external) && !settings.ai.externalAcknowledgedAt)
    return { ...base, available: false, model: instance.model, reason: "needs_acknowledgement", instance: null };
  return { ...base, available: true, model: instance.model, reason: null, instance };
}

/** Which providers this deployment can serve for a tenant (keys and URLs are deployment settings). */
export function providerAvailability(settings: TenantSettings): Record<AiProviderSetting, boolean> {
  const cfg = config();
  return {
    anthropic: !!cfg.ANTHROPIC_API_KEY,
    "openai-compatible": !!cfg.OPENAI_COMPAT_BASE_URL && !!(settings.ai.model ?? cfg.OPENAI_COMPAT_MODEL),
    mock: mockAllowed(settings),
    disabled: true,
  };
}

/** What the UI needs to show or hide AI features. */
export function aiStatus(ctx: RequestContext): AiStatus {
  const { instance: _instance, ...status } = aiStatusFor(ctx.settings);
  return status;
}

let cachedEmbedder: EmbeddingProvider | undefined;

/** The deployment's embedding provider. "hash" needs no service and is the default. */
export function embedder(): EmbeddingProvider {
  if (cachedEmbedder) return cachedEmbedder;
  const cfg = config();
  if (cfg.EMBEDDINGS_PROVIDER === "openai-compatible") {
    if (!cfg.EMBEDDINGS_BASE_URL || !cfg.EMBEDDINGS_MODEL)
      throw new Error("EMBEDDINGS_PROVIDER=openai-compatible needs EMBEDDINGS_BASE_URL and EMBEDDINGS_MODEL.");
    cachedEmbedder = new OpenAiCompatibleEmbedder({
      baseURL: cfg.EMBEDDINGS_BASE_URL,
      model: cfg.EMBEDDINGS_MODEL,
      apiKey: cfg.EMBEDDINGS_API_KEY,
    });
  } else cachedEmbedder = new HashEmbedder();
  return cachedEmbedder;
}

// ---------------------------------------------------------------------------------------------
// Running prompts

export interface ResolvedCitation {
  chunkId: string;
  quote: string;
}

interface CallPlan {
  provider: LLMProvider;
  redactions: number;
  documents: SourceDocument[];
  redactText: (s: string) => string;
}

function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function tokensUsedThisMonth(tx: Tx): Promise<number> {
  const sum = await tx.aiInteraction.aggregate({
    _sum: { inputTokens: true, outputTokens: true },
    where: { createdAt: { gte: monthStart() } },
  });
  return (sum._sum.inputTokens ?? 0) + (sum._sum.outputTokens ?? 0);
}

async function prepare(ctx: RequestContext, documents: SourceDocument[]): Promise<CallPlan> {
  const status = aiStatusFor(ctx.settings);
  if (!status.available || !status.instance) throw new AiUnavailableError(status.reason ?? "disabled");
  const provider = status.instance;
  const needsRedaction = (status.external || provider.external) && ctx.settings.ai.redactPii;
  const { names, used } = await withContext(ctx, async (tx) => ({
    used: ctx.settings.ai.monthlyTokenQuota != null ? await tokensUsedThisMonth(tx) : 0,
    names: needsRedaction ? await directoryNames(tx) : [],
  }));
  if (ctx.settings.ai.monthlyTokenQuota != null && used >= ctx.settings.ai.monthlyTokenQuota)
    throw new AiUnavailableError("quota_exceeded");
  let redactions = 0;
  const redactText = (s: string) => {
    if (!needsRedaction) return s;
    const r = redact(s, names);
    redactions += r.count;
    return r.text;
  };
  return {
    provider,
    get redactions() {
      return redactions;
    },
    documents: documents.map((d) => ({ ...d, text: redactText(d.text) })),
    redactText,
  };
}

/** Full names and name parts of everyone in the tenant's directory, former members included. */
async function directoryNames(tx: Tx): Promise<string[]> {
  const rows = await tx.tenantMembership.findMany({ select: { user: { select: { name: true } } } });
  const names = new Set<string>();
  for (const r of rows) {
    const full = r.user.name.trim();
    if (!full) continue;
    names.add(full);
    for (const part of full.split(/[\s-]+/)) if (part.length >= 4 && !/^(al|el|bin|ibn)$/i.test(part)) names.add(part);
  }
  return [...names];
}

function hashInput(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LogEntry {
  feature: string;
  promptId: string;
  promptVersion: number;
  provider: string;
  model: string;
  inputHash: string;
  documents: SourceDocument[];
  output?: unknown;
  citations?: ResolvedCitation[];
  grounding: "knowledge_base" | "general" | "none";
  redactions: number;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs: number;
  outcome: "ok" | "refused" | "invalid_output" | "error";
  error?: string;
}

async function logInteraction(ctx: RequestContext, entry: LogEntry): Promise<string> {
  const id = newId();
  await withContext(ctx, (tx) =>
    tx.aiInteraction.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        membershipId: ctx.membershipId,
        feature: entry.feature,
        provider: entry.provider,
        model: entry.model,
        promptId: entry.promptId,
        promptVersion: entry.promptVersion,
        inputHash: entry.inputHash,
        retrievedChunkIds: entry.documents.map((d) => d.id).filter((x) => UUID.test(x)),
        output: (entry.output ?? undefined) as Prisma.InputJsonValue | undefined,
        citations: (entry.citations ?? undefined) as Prisma.InputJsonValue | undefined,
        grounding: entry.grounding,
        redactions: entry.redactions,
        inputTokens: entry.inputTokens ?? null,
        outputTokens: entry.outputTokens ?? null,
        latencyMs: entry.latencyMs,
        outcome: entry.outcome,
        error: entry.error?.slice(0, 1000) ?? null,
      },
    }),
  );
  return id;
}

async function fail(
  ctx: RequestContext,
  base: Omit<LogEntry, "outcome" | "grounding" | "latencyMs">,
  started: number,
  err: unknown,
): Promise<never> {
  const outcome =
    err instanceof AiRefusedError ? "refused" : err instanceof AiInvalidOutputError ? "invalid_output" : "error";
  const message = err instanceof Error ? err.message : String(err);
  const interactionId = await logInteraction(ctx, {
    ...base,
    grounding: "none",
    latencyMs: Date.now() - started,
    outcome,
    error: message,
  });
  logger().warn({ feature: base.feature, outcome, interactionId, err: message }, "ai call failed");
  throw new AiFailedError(
    outcome === "refused" ? "ai_refused" : outcome === "invalid_output" ? "ai_invalid_output" : "ai_error",
    message,
    interactionId,
  );
}

export interface AnswerRun {
  interactionId: string;
  text: string;
  citations: ResolvedCitation[];
  /** knowledge_base when at least one retrieved chunk was cited; otherwise general guidance. */
  grounding: "knowledge_base" | "general";
  model: string;
}

/** Runs a free-text prompt with citations. */
export async function runAnswer<I>(ctx: RequestContext, prompt: AnswerPrompt<I>, input: I): Promise<AnswerRun> {
  const plan = await prepare(ctx, prompt.documents(input));
  const messages: ChatTurn[] = prompt.messages(input).map((m) => ({ ...m, content: plan.redactText(m.content) }));
  const base = {
    feature: prompt.feature,
    promptId: prompt.id,
    promptVersion: prompt.version,
    provider: plan.provider.id,
    model: plan.provider.model,
    inputHash: hashInput({ system: prompt.system, messages, documents: plan.documents }),
    documents: plan.documents,
    redactions: plan.redactions,
  };
  const started = Date.now();
  let result: AnswerResult;
  try {
    result = await plan.provider.generate({
      system: prompt.system,
      messages,
      documents: plan.documents,
      effort: prompt.effort,
      maxTokens: prompt.maxTokens,
      mock: () => prompt.mock(input),
    });
  } catch (err) {
    return fail(ctx, base, started, err);
  }
  const citations: ResolvedCitation[] = [];
  for (const c of result.citations) {
    const doc = plan.documents[c.index];
    if (!doc) return fail(ctx, base, started, new AiInvalidOutputError(`Citation of unknown document ${c.index}.`));
    citations.push({ chunkId: doc.id, quote: c.quote });
  }
  const grounding = groundingOf(citations);
  const interactionId = await logInteraction(ctx, {
    ...base,
    model: result.model,
    output: { text: result.text },
    citations,
    grounding,
    inputTokens: result.usage.inputTokens,
    outputTokens: result.usage.outputTokens,
    latencyMs: Date.now() - started,
    outcome: "ok",
  });
  return { interactionId, text: result.text, citations, grounding, model: result.model };
}

/** Grounding label rule (ARCHITECTURE §10): an answer is grounded only if it cites a retrieved chunk. */
export function groundingOf(citations: readonly ResolvedCitation[]): "knowledge_base" | "general" {
  return citations.length > 0 ? "knowledge_base" : "general";
}

export interface StructuredRun<O> {
  interactionId: string;
  data: O;
  model: string;
}

/**
 * Runs a structured prompt. The output is rejected (and logged as invalid_output) when it cites
 * a chunk id that wasn't sent, or when `validate` reports problems.
 */
export async function runStructured<I, O>(
  ctx: RequestContext,
  prompt: StructuredPrompt<I, O>,
  input: I,
  validate?: (output: O) => string[],
): Promise<StructuredRun<O>> {
  const plan = await prepare(ctx, prompt.documents(input));
  const user = plan.redactText(prompt.user(input));
  const base = {
    feature: prompt.feature,
    promptId: prompt.id,
    promptVersion: prompt.version,
    provider: plan.provider.id,
    model: plan.provider.model,
    inputHash: hashInput({ system: prompt.system, user, documents: plan.documents }),
    documents: plan.documents,
    redactions: plan.redactions,
  };
  const started = Date.now();
  let data: O;
  let usage: { inputTokens: number | null; outputTokens: number | null };
  let model: string;
  try {
    const result = await plan.provider.generateStructured({
      system: prompt.system,
      user,
      documents: plan.documents,
      schema: prompt.schema,
      schemaName: prompt.schemaName,
      effort: prompt.effort,
      maxTokens: prompt.maxTokens,
      mock: () => prompt.mock(input),
    });
    ({ data, usage, model } = result);
  } catch (err) {
    return fail(ctx, base, started, err);
  }
  const sent = new Set(plan.documents.map((d) => d.id));
  const unknown = prompt.citedChunkIds(data).filter((id) => !sent.has(id));
  const problems = [
    ...(unknown.length ? [`Cites chunks that were not retrieved: ${unknown.join(", ")}`] : []),
    ...(validate?.(data) ?? []),
  ];
  if (problems.length)
    return fail(ctx, { ...base, model }, started, new AiInvalidOutputError(problems.join("; ")));
  const cited = prompt.citedChunkIds(data);
  const interactionId = await logInteraction(ctx, {
    ...base,
    model,
    output: data,
    citations: cited.map((chunkId) => ({ chunkId, quote: "" })),
    grounding: cited.length ? "knowledge_base" : plan.documents.length ? "general" : "none",
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    latencyMs: Date.now() - started,
    outcome: "ok",
  });
  return { interactionId, data, model };
}

export type AiDecision = "accepted" | "modified" | "rejected";

/** Records what a person did with an AI output (ARCHITECTURE §10: AI proposes, humans decide). */
export async function recordAiDecision(
  tx: Tx,
  ctx: RequestContext,
  interactionId: string,
  decision: AiDecision,
): Promise<void> {
  await tx.aiInteraction.update({
    where: { id: interactionId },
    data: { humanDecision: decision, decidedById: ctx.membershipId, decidedAt: new Date() },
  });
}

// ---------------------------------------------------------------------------------------------
// Settings (Admin › AI)

export const AiSettingsInputSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  model: z
    .string()
    .trim()
    .max(100)
    .transform((v) => v || null)
    .nullable()
    .default(null),
  redactPii: z.boolean().default(true),
  monthlyTokenQuota: z.number().int().min(1000).nullable().default(null),
  /** Required when switching to a provider that sends data outside the deployment. */
  acknowledgeExternal: z.boolean().default(false),
});
export type AiSettingsInput = z.input<typeof AiSettingsInputSchema>;

export async function updateAiSettings(ctx: RequestContext, raw: AiSettingsInput): Promise<TenantSettings["ai"]> {
  requirePermission(ctx, "ai:configure");
  const input = AiSettingsInputSchema.parse(raw);
  return withContext(
    ctx,
    async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: ctx.tenantId } });
      const settings = parseTenantSettings(tenant.settings);
      if (input.provider === "mock" && !mockAllowed(settings)) throw new AiUnavailableError("mock_not_allowed");
      const external = EXTERNAL_AI_PROVIDERS.includes(input.provider);
      const alreadyAcknowledged = external && settings.ai.provider === input.provider && !!settings.ai.externalAcknowledgedAt;
      if (external && !alreadyAcknowledged && !input.acknowledgeExternal)
        throw new ValidationError("Acknowledge that data will leave the deployment before using an external provider.", {
          field: "acknowledgeExternal",
        });
      const acknowledgedNow = external && !alreadyAcknowledged;
      const ai: TenantSettings["ai"] = {
        provider: input.provider,
        model: input.model,
        redactPii: input.redactPii,
        monthlyTokenQuota: input.monthlyTokenQuota,
        externalAcknowledgedAt: external
          ? acknowledgedNow
            ? new Date().toISOString()
            : settings.ai.externalAcknowledgedAt
          : null,
        externalAcknowledgedById: external
          ? acknowledgedNow
            ? ctx.membershipId
            : settings.ai.externalAcknowledgedById
          : null,
      };
      await tx.tenant.update({
        where: { id: ctx.tenantId },
        data: { settings: { ...(tenant.settings as object), ai } as Prisma.InputJsonValue },
      });
      if (acknowledgedNow)
        await audit(tx, ctx, {
          action: "ai.external_acknowledged",
          entityType: "tenant",
          entityId: ctx.tenantId,
          metadata: { provider: input.provider },
          reason: "Tenant Admin acknowledged that data leaves the deployment",
        });
      return ai;
    },
    { reason: "AI settings changed" },
  );
}

export interface AiUsageSummary {
  tokensThisMonth: number;
  quota: number | null;
  byFeature: Array<{ feature: string; calls: number; tokens: number; failures: number }>;
  recent: Array<{
    id: string;
    feature: string;
    provider: string;
    model: string;
    outcome: string;
    grounding: string;
    redactions: number;
    latencyMs: number;
    humanDecision: string | null;
    createdAt: Date;
  }>;
}

export async function aiUsage(ctx: RequestContext): Promise<AiUsageSummary> {
  requirePermission(ctx, "ai:configure");
  return withContext(ctx, async (tx) => {
    const since = monthStart();
    const grouped = await tx.aiInteraction.groupBy({
      by: ["feature", "outcome"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true },
    });
    const byFeature = new Map<string, { feature: string; calls: number; tokens: number; failures: number }>();
    for (const g of grouped) {
      const row = byFeature.get(g.feature) ?? { feature: g.feature, calls: 0, tokens: 0, failures: 0 };
      row.calls += g._count._all;
      row.tokens += (g._sum.inputTokens ?? 0) + (g._sum.outputTokens ?? 0);
      if (g.outcome !== "ok") row.failures += g._count._all;
      byFeature.set(g.feature, row);
    }
    const recent = await tx.aiInteraction.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        feature: true,
        provider: true,
        model: true,
        outcome: true,
        grounding: true,
        redactions: true,
        latencyMs: true,
        humanDecision: true,
        createdAt: true,
      },
    });
    return {
      tokensThisMonth: [...byFeature.values()].reduce((s, r) => s + r.tokens, 0),
      quota: ctx.settings.ai.monthlyTokenQuota,
      byFeature: [...byFeature.values()].sort((a, b) => a.feature.localeCompare(b.feature)),
      recent,
    };
  });
}
