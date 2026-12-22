import { advisorAnswer, bestPractice } from "@murshid/ai/prompts";
import type { Prisma, Tx } from "@murshid/db";
import { canInSomeScope, newId, pickText, type Locale, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { runAnswer, type ResolvedCitation } from "../ai";
import { withContext, type RequestContext } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";
import { retrieve, toSourceDocuments, type RetrievedChunk } from "../knowledge";

/**
 * Compliance advisor (docs/ARCHITECTURE.md §10, PLAN 2.3). Answers are grounded in the
 * knowledge base with citations; when nothing relevant is retrieved, or nothing retrieved is
 * cited, the answer is stored as general guidance and labelled so in the UI. Conversations are
 * private to their author (restrictive RLS policy own_conversations).
 */

export interface Citation {
  /** The [n] marker in the answer. */
  n: number;
  chunkId: string;
  quote: string;
}

export interface CitationView extends Citation {
  available: boolean;
  sourceTitle: LocalizedText | null;
  publisher: LocalizedText | null;
  documentTitle: string | null;
  sectionPath: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  /** Summaries stand in for the original wording of summary_only sources. */
  kind: "verbatim" | "summary" | null;
}

export interface MessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  grounding: "knowledge_base" | "general" | "none" | null;
  citations: CitationView[];
  /** Paragraphs of a grounded answer that cite nothing (ARCHITECTURE §10 rule 1). */
  uncitedParagraphs: number[];
  createdAt: Date;
}

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: Date;
}

/** Indexes of substantive paragraphs without a [n] marker. Short lead-ins and closers are ignored. */
export function uncitedParagraphs(text: string): number[] {
  return text
    .split(/\n{2,}|\n(?=- )/)
    .map((p, i) => ({ p: p.trim(), i }))
    .filter(({ p }) => p.length >= 120 && !/\[\d+\]/.test(p))
    .map(({ i }) => i);
}

function toCitations(resolved: ResolvedCitation[]): Citation[] {
  return resolved.map((c, i) => ({ n: i + 1, chunkId: c.chunkId, quote: c.quote }));
}

async function citationViews(tx: Tx, citations: Citation[]): Promise<CitationView[]> {
  if (!citations.length) return [];
  const chunks = await tx.knowledgeChunk.findMany({
    where: { id: { in: [...new Set(citations.map((c) => c.chunkId))] } },
    include: { source: { select: { title: true, publisher: true } }, document: { select: { title: true } } },
  });
  const byId = new Map(chunks.map((c) => [c.id, c]));
  return citations.map((c) => {
    const chunk = byId.get(c.chunkId);
    return {
      ...c,
      available: !!chunk,
      sourceTitle: (chunk?.source.title as LocalizedText | undefined) ?? null,
      publisher: (chunk?.source.publisher as LocalizedText | null | undefined) ?? null,
      documentTitle: chunk?.document.title ?? null,
      sectionPath: chunk?.sectionPath ?? null,
      pageStart: chunk?.pageStart ?? null,
      pageEnd: chunk?.pageEnd ?? null,
      kind: chunk?.kind ?? null,
    };
  });
}

/**
 * The advisor answers from the tenant's knowledge base and the framework text, not from scoped records,
 * so a grant in any scope is enough: a domain owner (scoped to their domains) may use it too.
 */
function requireAdvisor(ctx: RequestContext): void {
  if (!canInSomeScope(ctx.subject, "advisor:use")) throw new ForbiddenError("advisor:use");
}

function parseCitations(value: unknown): Citation[] {
  return Array.isArray(value) ? (value as Citation[]) : [];
}

export async function listConversations(ctx: RequestContext): Promise<ConversationSummary[]> {
  requireAdvisor(ctx);
  return withContext(ctx, (tx) =>
    tx.advisorConversation.findMany({
      where: { membershipId: ctx.membershipId ?? undefined },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: { id: true, title: true, updatedAt: true },
    }),
  );
}

export async function getConversation(
  ctx: RequestContext,
  conversationId: string,
): Promise<{ id: string; title: string; controlId: string | null; messages: MessageView[] }> {
  requireAdvisor(ctx);
  return withContext(ctx, async (tx) => {
    const conv = await tx.advisorConversation.findUnique({
      where: { id: conversationId },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!conv) throw new NotFoundError("Conversation");
    const messages: MessageView[] = [];
    for (const m of conv.messages) {
      const citations = await citationViews(tx, parseCitations(m.citations));
      messages.push({
        id: m.id,
        role: m.role,
        content: m.content,
        grounding: m.grounding,
        citations,
        uncitedParagraphs: m.role === "assistant" && m.grounding === "knowledge_base" ? uncitedParagraphs(m.content) : [],
        createdAt: m.createdAt,
      });
    }
    return { id: conv.id, title: conv.title, controlId: conv.controlId, messages };
  });
}

export const AskSchema = z.object({
  conversationId: z.uuid().nullable().default(null),
  question: z.string().trim().min(2).max(4000),
  /** The control the user opened the advisor from; its tagged passages rank higher. */
  controlId: z.uuid().nullable().default(null),
  locale: z.enum(["ar", "en"]).default("ar"),
});
export type AskInput = z.input<typeof AskSchema>;

interface ControlFocus {
  id: string;
  frameworkId: string;
  key: string;
  label: string;
}

async function controlFocus(tx: Tx, controlId: string | null, locale: Locale): Promise<ControlFocus | null> {
  if (!controlId) return null;
  const control = await tx.control.findUnique({
    where: { id: controlId },
    include: { framework: { select: { code: true } } },
  });
  if (!control) throw new NotFoundError("Control");
  const title = pickText(control.title, locale);
  return {
    id: control.id,
    frameworkId: control.frameworkId,
    key: `${control.framework.code}:${control.code}`,
    label: `${control.framework.code} ${control.code}${title ? ` ${title}` : ""}`,
  };
}

/** The label of the control a conversation is about, or null when it no longer exists. */
export async function controlFocusLabel(ctx: RequestContext, controlId: string, locale: Locale): Promise<string | null> {
  requireAdvisor(ctx);
  return withContext(ctx, async (tx) => {
    try {
      return (await controlFocus(tx, controlId, locale))?.label ?? null;
    } catch (e) {
      if (e instanceof NotFoundError) return null;
      throw e;
    }
  });
}

/** Asks the advisor. Creates the conversation on the first question; nothing is stored if the AI call fails. */
export async function ask(ctx: RequestContext, raw: AskInput): Promise<{ conversationId: string; message: MessageView }> {
  requireAdvisor(ctx);
  const input = AskSchema.parse(raw);
  if (!ctx.membershipId) throw new NotFoundError("Membership");

  const { history, chunks, focus } = await withContext(ctx, async (tx) => {
    let controlId = input.controlId;
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];
    if (input.conversationId) {
      const conv = await tx.advisorConversation.findUnique({
        where: { id: input.conversationId },
        include: { messages: { orderBy: { createdAt: "desc" }, take: 10 } },
      });
      if (!conv) throw new NotFoundError("Conversation");
      controlId ??= conv.controlId;
      history = conv.messages.reverse().map((m) => ({ role: m.role, content: m.content }));
    }
    const focus = await controlFocus(tx, controlId, input.locale);
    const chunks = await retrieve(tx, {
      text: input.question,
      boostControlKeys: focus ? [focus.key] : undefined,
    });
    return { history, chunks, focus };
  });

  const run = await runAnswer(ctx, advisorAnswer, {
    locale: input.locale,
    question: input.question,
    history,
    documents: toSourceDocuments(chunks, input.locale),
    focus: focus?.label ?? null,
  });
  const citations = toCitations(run.citations);

  return withContext(ctx, async (tx) => {
    let conversationId = input.conversationId;
    if (!conversationId) {
      conversationId = newId();
      await tx.advisorConversation.create({
        data: {
          id: conversationId,
          tenantId: ctx.tenantId,
          membershipId: ctx.membershipId!,
          frameworkId: focus?.frameworkId ?? null,
          controlId: focus?.id ?? null,
          title: input.question.replace(/\s+/g, " ").slice(0, 120),
        },
      });
    } else {
      await tx.advisorConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    }
    const now = Date.now();
    await tx.advisorMessage.create({
      data: { id: newId(), tenantId: ctx.tenantId, conversationId, role: "user", content: input.question, createdAt: new Date(now) },
    });
    const messageId = newId();
    const created = await tx.advisorMessage.create({
      data: {
        id: messageId,
        tenantId: ctx.tenantId,
        conversationId,
        role: "assistant",
        content: run.text,
        citations: citations as unknown as Prisma.InputJsonValue,
        grounding: run.grounding,
        aiInteractionId: run.interactionId,
        createdAt: new Date(now + 1),
      },
    });
    return {
      conversationId,
      message: {
        id: created.id,
        role: "assistant",
        content: run.text,
        grounding: run.grounding,
        citations: await citationViews(tx, citations),
        uncitedParagraphs: run.grounding === "knowledge_base" ? uncitedParagraphs(run.text) : [],
        createdAt: created.createdAt,
      },
    };
  });
}

export async function deleteConversation(ctx: RequestContext, conversationId: string): Promise<void> {
  requireAdvisor(ctx);
  await withContext(ctx, async (tx) => {
    const res = await tx.advisorConversation.deleteMany({ where: { id: conversationId } });
    if (res.count === 0) throw new NotFoundError("Conversation");
  });
}

export interface BestPracticeView {
  text: string;
  grounding: "knowledge_base" | "general";
  citations: CitationView[];
  interactionId: string;
}

/** What a mature implementation of a control looks like and what evidence auditors accept. */
export async function controlBestPractice(
  ctx: RequestContext,
  controlId: string,
  locale: Locale,
): Promise<BestPracticeView> {
  requireAdvisor(ctx);
  const { focus, chunks } = await withContext(ctx, async (tx) => {
    const focus = (await controlFocus(tx, controlId, locale))!;
    const query = `${focus.label} mature implementation evidence ${locale === "ar" ? "التطبيق الناضج الأدلة" : ""}`;
    let chunks: RetrievedChunk[] = await retrieve(tx, {
      text: query,
      requireControlKeys: [focus.key],
      boostControlKeys: [focus.key],
      limit: 8,
    });
    if (!chunks.length) chunks = await retrieve(tx, { text: focus.label, limit: 6 });
    return { focus, chunks };
  });
  const run = await runAnswer(ctx, bestPractice, {
    locale,
    control: focus.label,
    documents: toSourceDocuments(chunks, locale),
  });
  const citations = toCitations(run.citations);
  return {
    text: run.text,
    grounding: run.grounding,
    citations: await withContext(ctx, (tx) => citationViews(tx, citations)),
    interactionId: run.interactionId,
  };
}
