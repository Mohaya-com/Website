import { createHash } from "node:crypto";
import { chunkTagging, longestSharedRun, MAX_SHARED_WORDS, ruleTags, sectionSummary, type TagCandidate } from "@murshid/ai/prompts";
import type { Tx } from "@murshid/db";
import { newId, normalizeForSearch, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { aiStatus, embedder, runStructured } from "../ai";
import { requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { chunkBlocks, dominantLanguage, SECTION_SEPARATOR, type ChunkDraft } from "./chunk";
import { MAX_UPLOAD_BYTES, parseDocument, UnsupportedDocumentError } from "./parse";
import { vectorLiteral } from "./retrieve";

/**
 * Knowledge base: reference sources, their documents and the searchable chunks. The original
 * file is parsed and discarded; only chunks are stored (summaries only, for summary_only
 * sources). Global sources are read-only to tenants.
 */

export type Licence = "public" | "licensed" | "summary_only" | "internal";

export interface SourceRow {
  id: string;
  code: string;
  title: LocalizedText;
  publisher: LocalizedText | null;
  licence: Licence;
  frameworkCodes: string[];
  url: string | null;
  note: string | null;
  scope: "global" | "tenant";
  documentCount: number;
  chunkCount: number;
}

export async function listSources(ctx: RequestContext): Promise<SourceRow[]> {
  requirePermission(ctx, "knowledge:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.referenceSource.findMany({
      include: { _count: { select: { documents: true, chunks: true } } },
      orderBy: [{ tenantId: { sort: "asc", nulls: "first" } }, { code: "asc" }],
    });
    return rows.map((s) => ({
      id: s.id,
      code: s.code,
      title: s.title as LocalizedText,
      publisher: (s.publisher as LocalizedText | null) ?? null,
      licence: s.licence,
      frameworkCodes: s.frameworkCodes,
      url: s.url,
      note: s.note,
      scope: s.tenantId ? "tenant" : "global",
      documentCount: s._count.documents,
      chunkCount: s._count.chunks,
    }));
  });
}

const Text = z.string().trim().max(300);

export const SourceInputSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,59}$/, "Letters, digits, dot, dash or underscore"),
  title: z.object({ ar: Text, en: Text }).refine((t) => t.ar || t.en, "A title is required"),
  publisher: z.object({ ar: Text, en: Text }).nullable().default(null),
  licence: z.enum(["public", "licensed", "summary_only", "internal"]),
  frameworkCodes: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  url: z.url().nullable().default(null),
  note: z.string().trim().max(1000).nullable().default(null),
});
export type SourceInput = z.input<typeof SourceInputSchema>;

export async function createSource(ctx: RequestContext, raw: SourceInput): Promise<string> {
  requirePermission(ctx, "knowledge:manage");
  const input = SourceInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const exists = await tx.referenceSource.findFirst({ where: { tenantId: ctx.tenantId, code: input.code } });
    if (exists) throw new ConflictError(`A source with code ${input.code} already exists.`);
    const id = newId();
    await tx.referenceSource.create({
      data: { id, tenantId: ctx.tenantId, ...input, publisher: input.publisher ?? undefined, createdById: ctx.membershipId },
    });
    return id;
  });
}

export async function updateSourceLicence(ctx: RequestContext, sourceId: string, licence: Licence): Promise<void> {
  requirePermission(ctx, "knowledge:manage");
  await withContext(
    ctx,
    async (tx) => {
      const source = await tx.referenceSource.findFirst({ where: { id: sourceId, tenantId: ctx.tenantId } });
      if (!source) throw new NotFoundError("Source");
      try {
        await tx.referenceSource.update({ where: { id: sourceId }, data: { licence } });
      } catch (err) {
        if (String(err).includes("verbatim"))
          throw new ConflictError("Remove the documents stored in full before restricting this source to summaries.");
        throw err;
      }
    },
    { reason: "Source licence changed" },
  );
}

// ---------------------------------------------------------------------------------------------
// Documents and ingestion

export interface DocumentRow {
  id: string;
  sourceId: string;
  title: string;
  fileName: string;
  mimeType: string;
  language: string;
  sizeBytes: number;
  status: "pending" | "processing" | "ready" | "failed";
  pageCount: number | null;
  chunkCount: number;
  suggestedChunks: number;
  error: string | null;
  createdAt: Date;
}

export async function listDocuments(ctx: RequestContext, sourceId: string): Promise<DocumentRow[]> {
  requirePermission(ctx, "knowledge:read");
  return withContext(ctx, async (tx) => {
    const docs = await tx.sourceDocument.findMany({ where: { sourceId }, orderBy: { createdAt: "desc" } });
    const suggested = await tx.knowledgeChunk.groupBy({
      by: ["documentId"],
      where: { sourceId, tagStatus: "suggested", controlKeys: { isEmpty: false } },
      _count: { _all: true },
    });
    const counts = new Map(suggested.map((s) => [s.documentId, s._count._all]));
    return docs.map((d) => ({
      id: d.id,
      sourceId: d.sourceId,
      title: d.title,
      fileName: d.fileName,
      mimeType: d.mimeType,
      language: d.language,
      sizeBytes: d.sizeBytes,
      status: d.status,
      pageCount: d.pageCount,
      chunkCount: d.chunkCount,
      suggestedChunks: counts.get(d.id) ?? 0,
      error: d.error,
      createdAt: d.createdAt,
    }));
  });
}

export interface IngestInput {
  sourceId: string;
  title?: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface IngestResult {
  documentId: string;
  status: "ready" | "failed";
  chunkCount: number;
  error: string | null;
}

/** Tag candidates: controls of the source's frameworks, or of every visible framework. */
async function tagCandidates(tx: Tx, frameworkCodes: string[]): Promise<TagCandidate[]> {
  const controls = await tx.control.findMany({
    where: {
      framework: { status: { not: "retired" }, ...(frameworkCodes.length ? { code: { in: frameworkCodes } } : {}) },
    },
    select: { code: true, title: true, framework: { select: { code: true } } },
  });
  const seen = new Set<string>();
  const out: TagCandidate[] = [];
  for (const c of controls) {
    const key = `${c.framework.code}:${c.code}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const title = c.title as LocalizedText;
    out.push({ key, frameworkCode: c.framework.code, code: c.code, title: [title.en, title.ar].filter(Boolean).join(" / ") });
  }
  return out;
}

interface StoredChunk extends ChunkDraft {
  id: string;
  kind: "verbatim" | "summary";
  controlKeys: string[];
}

function searchTextOf(c: { sectionPath: string[]; heading: string | null; content: string }): string {
  return normalizeForSearch([c.sectionPath.join(" "), c.content].join("\n"));
}

/**
 * Parses, chunks, tags and indexes a document. Runs synchronously; the AI calls for
 * summary_only sources run outside the database transaction. Failures are recorded on the
 * document so an admin can see why.
 */
export async function ingestDocument(ctx: RequestContext, input: IngestInput): Promise<IngestResult> {
  requirePermission(ctx, "knowledge:manage");
  return ingest(ctx, input, {});
}

export const SUPPORTING_SOURCE_CODE = "assessment-uploads";

/**
 * A document an assessor uploads for one control during an assessment. It goes into the
 * tenant's internal "Assessment uploads" source, tagged (confirmed) with that control, so the
 * level suggestion can read it. Needs assessment:manage rather than knowledge:manage.
 */
export async function ingestSupportingDocument(
  ctx: RequestContext,
  input: Omit<IngestInput, "sourceId"> & { controlKey: string },
): Promise<IngestResult> {
  requirePermission(ctx, "assessment:manage");
  const sourceId = await withContext(ctx, async (tx) => {
    const existing = await tx.referenceSource.findFirst({ where: { tenantId: ctx.tenantId, code: SUPPORTING_SOURCE_CODE } });
    if (existing) return existing.id;
    const id = newId();
    await tx.referenceSource.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        code: SUPPORTING_SOURCE_CODE,
        title: { ar: "مرفقات التقييم", en: "Assessment uploads" },
        publisher: { ar: "البنك", en: "The bank" },
        licence: "internal",
        frameworkCodes: [input.controlKey.split(":")[0]!],
        note: "Documents uploaded by assessors as supporting material for a control.",
        createdById: ctx.membershipId,
      },
    });
    return id;
  });
  return ingest(ctx, { ...input, sourceId }, { forceControlKeys: [input.controlKey] });
}

async function ingest(
  ctx: RequestContext,
  input: IngestInput,
  options: { forceControlKeys?: string[] },
): Promise<IngestResult> {
  if (input.bytes.byteLength === 0) throw new ValidationError("The file is empty.");
  if (input.bytes.byteLength > MAX_UPLOAD_BYTES) throw new ValidationError("The file is larger than 20 MB.");
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const documentId = newId();

  const { source, candidates } = await withContext(ctx, async (tx) => {
    const source = await tx.referenceSource.findFirst({ where: { id: input.sourceId, tenantId: ctx.tenantId } });
    if (!source) throw new NotFoundError("Source");
    const duplicate = await tx.sourceDocument.findFirst({ where: { sourceId: source.id, sha256 } });
    if (duplicate) throw new ConflictError("This file is already in the source.", { documentId: duplicate.id });
    await tx.sourceDocument.create({
      data: {
        id: documentId,
        tenantId: ctx.tenantId,
        sourceId: source.id,
        title: (input.title?.trim() || input.fileName).slice(0, 300),
        fileName: input.fileName.slice(0, 300),
        mimeType: input.mimeType.slice(0, 200) || "application/octet-stream",
        language: "en",
        sha256,
        sizeBytes: input.bytes.byteLength,
        status: "processing",
        uploadedById: ctx.membershipId,
      },
    });
    return { source, candidates: await tagCandidates(tx, source.frameworkCodes) };
  });

  const failDocument = async (message: string): Promise<IngestResult> => {
    await withContext(ctx, (tx) =>
      tx.sourceDocument.update({ where: { id: documentId }, data: { status: "failed", error: message.slice(0, 1000) } }),
    );
    return { documentId, status: "failed", chunkCount: 0, error: message };
  };

  let pageCount: number | null;
  let drafts: ChunkDraft[];
  try {
    const parsed = await parseDocument(input.bytes, input.mimeType, input.fileName);
    pageCount = parsed.pageCount;
    drafts = chunkBlocks(parsed.blocks);
  } catch (err) {
    return failDocument(
      err instanceof UnsupportedDocumentError ? err.message : `The file could not be read: ${(err as Error).message}`,
    );
  }
  if (drafts.length === 0) return failDocument("No text was found. Scanned documents need OCR first.");

  const chunks: StoredChunk[] = [];
  if (source.licence === "summary_only") {
    if (!aiStatus(ctx).available)
      return failDocument("This source allows summaries only, and summaries need an AI provider. Enable AI in Admin › AI.");
    for (const d of drafts) {
      try {
        const { data } = await runStructured(ctx, sectionSummary, {
          sourceTitle: (source.title as LocalizedText).en || (source.title as LocalizedText).ar,
          heading: d.heading,
          sectionPath: d.sectionPath,
          text: d.content,
          language: d.language,
        });
        // Licence gate: a summary that reproduces the original is rejected, never stored.
        if (longestSharedRun(data.summary, d.content) >= MAX_SHARED_WORDS)
          return failDocument(`The summary of "${d.heading ?? d.ordinal}" repeated the original wording and was rejected.`);
        const content = [data.summary, ...data.keyPoints.map((k) => `- ${k}`)].join("\n");
        chunks.push({ ...d, id: newId(), kind: "summary", content, language: dominantLanguage(content), controlKeys: [] });
      } catch (err) {
        return failDocument(`Summarising failed: ${(err as Error).message}`);
      }
    }
  } else {
    for (const d of drafts) chunks.push({ ...d, id: newId(), kind: "verbatim", controlKeys: [] });
  }

  // Rule tags from clause numbers and titles, taken from the original text (also for summaries).
  chunks.forEach((c, i) => {
    const original = drafts[i]!;
    const tags = ruleTags({ heading: original.heading, sectionPath: original.sectionPath, text: original.content, candidates });
    c.controlKeys = [...new Set([...(options.forceControlKeys ?? []), ...tags])];
  });
  const vectors = await embedder().embed(
    chunks.map((c) => [c.sectionPath.join(SECTION_SEPARATOR), c.content].join("\n")),
    "document",
  );
  const language = dominantLanguage(chunks.map((c) => c.content).join("\n").slice(0, 20_000));

  await withContext(ctx, async (tx) => {
    await tx.knowledgeChunk.createMany({
      data: chunks.map((c) => ({
        id: c.id,
        tenantId: ctx.tenantId,
        documentId,
        sourceId: source.id,
        ordinal: c.ordinal,
        sectionPath: c.sectionPath.join(SECTION_SEPARATOR),
        heading: c.heading,
        content: c.content,
        kind: c.kind,
        language: c.language,
        pageStart: c.pageStart,
        pageEnd: c.pageEnd,
        frameworkCodes: frameworkCodesOf(c.controlKeys, source.frameworkCodes),
        controlKeys: c.controlKeys,
        tagStatus: options.forceControlKeys?.length ? "confirmed" : "suggested",
        tokenCount: c.tokenCount,
        searchText: searchTextOf(c),
      })),
    });
    for (let i = 0; i < chunks.length; i++)
      await tx.$executeRaw`UPDATE app.knowledge_chunk SET embedding = ${vectorLiteral(vectors[i]!)}::public.vector WHERE id = ${chunks[i]!.id}::uuid`;
    await tx.sourceDocument.update({
      where: { id: documentId },
      data: { status: "ready", chunkCount: chunks.length, pageCount, language, error: null },
    });
  });
  return { documentId, status: "ready", chunkCount: chunks.length, error: null };
}

function frameworkCodesOf(controlKeys: string[], sourceCodes: string[]): string[] {
  return [...new Set([...sourceCodes, ...controlKeys.map((k) => k.split(":")[0]!)])].sort();
}

export async function deleteDocument(ctx: RequestContext, documentId: string): Promise<void> {
  requirePermission(ctx, "knowledge:manage");
  await withContext(
    ctx,
    async (tx) => {
      const doc = await tx.sourceDocument.findFirst({ where: { id: documentId, tenantId: ctx.tenantId } });
      if (!doc) throw new NotFoundError("Document");
      await tx.sourceDocument.delete({ where: { id: documentId } });
    },
    { reason: "Knowledge document removed" },
  );
}

// ---------------------------------------------------------------------------------------------
// Chunks and tags

export interface ChunkRow {
  id: string;
  ordinal: number;
  sectionPath: string;
  heading: string | null;
  content: string;
  kind: "verbatim" | "summary";
  language: string;
  pageStart: number | null;
  pageEnd: number | null;
  controlKeys: string[];
  tagStatus: "suggested" | "confirmed";
}

export async function getDocument(
  ctx: RequestContext,
  documentId: string,
): Promise<{ document: DocumentRow & { sourceTitle: LocalizedText; licence: Licence; editable: boolean }; chunks: ChunkRow[] }> {
  requirePermission(ctx, "knowledge:read");
  return withContext(ctx, async (tx) => {
    const d = await tx.sourceDocument.findUnique({ where: { id: documentId }, include: { source: true } });
    if (!d) throw new NotFoundError("Document");
    const chunks = await tx.knowledgeChunk.findMany({
      where: { documentId },
      orderBy: { ordinal: "asc" },
      select: {
        id: true,
        ordinal: true,
        sectionPath: true,
        heading: true,
        content: true,
        kind: true,
        language: true,
        pageStart: true,
        pageEnd: true,
        controlKeys: true,
        tagStatus: true,
      },
    });
    return {
      document: {
        id: d.id,
        sourceId: d.sourceId,
        title: d.title,
        fileName: d.fileName,
        mimeType: d.mimeType,
        language: d.language,
        sizeBytes: d.sizeBytes,
        status: d.status,
        pageCount: d.pageCount,
        chunkCount: d.chunkCount,
        suggestedChunks: chunks.filter((c) => c.tagStatus === "suggested" && c.controlKeys.length).length,
        error: d.error,
        createdAt: d.createdAt,
        sourceTitle: d.source.title as LocalizedText,
        licence: d.source.licence,
        editable: d.tenantId === ctx.tenantId,
      },
      chunks,
    };
  });
}

/** Sets a chunk's control tags (validated against the framework catalogue) and confirms them. */
export async function setChunkTags(ctx: RequestContext, chunkId: string, controlKeys: string[]): Promise<void> {
  requirePermission(ctx, "knowledge:manage");
  await withContext(ctx, async (tx) => {
    const chunk = await tx.knowledgeChunk.findFirst({
      where: { id: chunkId, tenantId: ctx.tenantId },
      include: { source: { select: { frameworkCodes: true } } },
    });
    if (!chunk) throw new NotFoundError("Chunk");
    const known = new Set((await tagCandidates(tx, [])).map((c) => c.key));
    const keys = [...new Set(controlKeys.map((k) => k.trim()).filter(Boolean))];
    const unknown = keys.filter((k) => !known.has(k));
    if (unknown.length) throw new ValidationError(`Unknown controls: ${unknown.join(", ")}`, { unknown });
    await tx.knowledgeChunk.update({
      where: { id: chunkId },
      data: { controlKeys: keys, frameworkCodes: frameworkCodesOf(keys, chunk.source.frameworkCodes), tagStatus: "confirmed" },
    });
  });
}

/** Confirms every suggested tag of a document as it stands. */
export async function confirmDocumentTags(ctx: RequestContext, documentId: string): Promise<number> {
  requirePermission(ctx, "knowledge:manage");
  return withContext(ctx, async (tx) => {
    const doc = await tx.sourceDocument.findFirst({ where: { id: documentId, tenantId: ctx.tenantId } });
    if (!doc) throw new NotFoundError("Document");
    const res = await tx.knowledgeChunk.updateMany({
      where: { documentId, tagStatus: "suggested" },
      data: { tagStatus: "confirmed" },
    });
    return res.count;
  });
}

/**
 * Asks the AI provider to suggest control tags for a document's unconfirmed chunks, adding to
 * the rule-based tags. The suggestions stay "suggested" until an admin confirms them.
 */
export async function suggestTagsWithAi(ctx: RequestContext, documentId: string): Promise<number> {
  requirePermission(ctx, "knowledge:manage");
  const { chunks, candidates } = await withContext(ctx, async (tx) => {
    const doc = await tx.sourceDocument.findFirst({
      where: { id: documentId, tenantId: ctx.tenantId },
      include: { source: { select: { frameworkCodes: true } } },
    });
    if (!doc) throw new NotFoundError("Document");
    return {
      chunks: await tx.knowledgeChunk.findMany({
        where: { documentId, tagStatus: "suggested" },
        orderBy: { ordinal: "asc" },
        include: { source: { select: { frameworkCodes: true } } },
      }),
      candidates: await tagCandidates(tx, doc.source.frameworkCodes),
    };
  });
  const allowed = new Set(candidates.map((c) => c.key));
  let changed = 0;
  for (const c of chunks) {
    const { data } = await runStructured(
      ctx,
      chunkTagging,
      { heading: c.heading, sectionPath: c.sectionPath.split(SECTION_SEPARATOR), text: c.content, candidates },
      (o) => {
        const bad = o.controlKeys.filter((k) => !allowed.has(k));
        return bad.length ? [`Unknown control keys: ${bad.join(", ")}`] : [];
      },
    );
    const merged = [...new Set([...c.controlKeys, ...data.controlKeys])];
    if (merged.length === c.controlKeys.length) continue;
    changed++;
    await withContext(ctx, (tx) =>
      tx.knowledgeChunk.update({
        where: { id: c.id },
        data: { controlKeys: merged, frameworkCodes: frameworkCodesOf(merged, c.source.frameworkCodes) },
      }),
    );
  }
  return changed;
}
