import type { SourceDocument } from "@murshid/ai";
import { Prisma, type Tx } from "@murshid/db";
import { normalizeForSearch, pickText, searchTokens, type Locale, type LocalizedText } from "@murshid/shared";
import { embedder } from "../ai";
import { SECTION_SEPARATOR } from "./chunk";

/**
 * Hybrid retrieval (docs/ARCHITECTURE.md §10): pgvector cosine similarity, Postgres full-text
 * search (arabic + english configurations) and trigram word similarity, fused with reciprocal
 * rank fusion. Row-level security limits results to the tenant's own and global sources.
 */

export interface RetrievalQuery {
  text: string;
  /** Only chunks of these frameworks (by chunk tags or source framework codes). */
  frameworkCodes?: string[];
  /** Chunks tagged with these controls rank higher. */
  boostControlKeys?: string[];
  /** Only chunks tagged with one of these controls; with boostControlKeys, tagged chunks count as relevant. */
  requireControlKeys?: string[];
  sourceIds?: string[];
  limit?: number;
}

export interface RetrievedChunk {
  id: string;
  sourceId: string;
  documentId: string;
  sourceCode: string;
  sourceTitle: LocalizedText;
  publisher: LocalizedText | null;
  licence: "public" | "licensed" | "summary_only" | "internal";
  kind: "verbatim" | "summary";
  heading: string | null;
  sectionPath: string;
  content: string;
  pageStart: number | null;
  pageEnd: number | null;
  language: string;
  controlKeys: string[];
  documentTitle: string;
  score: number;
}

/**
 * When a chunk counts as relevant. A text match alone is not enough (one shared common word
 * would do), so it needs some semantic similarity too. Tuned on the fixture set in
 * knowledge.int.test.ts; off-topic questions score below 0.06 with the hash embedder.
 */
export const RELEVANCE = { vector: 0.25, vectorWithTextMatch: 0.1, trigram: 0.5 } as const;
const CANDIDATES = 30;
const RRF_K = 60;

/** Reciprocal rank fusion: Σ 1 / (k + rank) over every list a chunk appears in (rank from 1). */
export function rrf(lists: ReadonlyArray<readonly string[]>, k = RRF_K): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of lists)
    list.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  return scores;
}

/** OR-query of the question's words for to_tsquery; tokens are letters and digits only. */
export function orQuery(text: string): string | null {
  const tokens = [...new Set(searchTokens(normalizeForSearch(text)).filter((t) => t.length > 1))].slice(0, 32);
  return tokens.length ? tokens.join(" | ") : null;
}

export function vectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x.toFixed(6) : "0")).join(",")}]`;
}

export async function retrieve(tx: Tx, query: RetrievalQuery): Promise<RetrievedChunk[]> {
  const limit = query.limit ?? 6;
  const normalized = normalizeForSearch(query.text);
  const tsq = orQuery(query.text);
  const [vector] = await embedder().embed([query.text], "query");

  const filters: Prisma.Sql[] = [Prisma.sql`d.status = 'ready'`];
  if (query.frameworkCodes?.length)
    filters.push(Prisma.sql`(c.framework_codes && ${query.frameworkCodes}::text[] OR s.framework_codes && ${query.frameworkCodes}::text[])`);
  if (query.requireControlKeys?.length) filters.push(Prisma.sql`c.control_keys && ${query.requireControlKeys}::text[]`);
  if (query.sourceIds?.length) filters.push(Prisma.sql`c.source_id = ANY(${query.sourceIds}::uuid[])`);
  const where = Prisma.join(filters, " AND ");
  const from = Prisma.sql`app.knowledge_chunk c JOIN app.source_document d ON d.id = c.document_id JOIN app.reference_source s ON s.id = c.source_id`;

  const vectorRows = vector
    ? await tx.$queryRaw<Array<{ id: string; sim: number }>>`
        SELECT c.id, 1 - (c.embedding <=> ${vectorLiteral(vector)}::public.vector) AS sim
        FROM ${from} WHERE c.embedding IS NOT NULL AND ${where}
        ORDER BY c.embedding <=> ${vectorLiteral(vector)}::public.vector LIMIT ${CANDIDATES}`
    : [];
  const ftsRows = tsq
    ? await tx.$queryRaw<Array<{ id: string; rank: number; sim: number | null }>>`
        WITH q AS (SELECT to_tsquery('pg_catalog.arabic', ${tsq}) || to_tsquery('pg_catalog.english', ${tsq}) AS q)
        SELECT c.id, ts_rank_cd(c.tsv, q.q) AS rank,
               ${vector ? Prisma.sql`1 - (c.embedding <=> ${vectorLiteral(vector)}::public.vector)` : Prisma.sql`NULL::float8`} AS sim
        FROM ${from}, q WHERE c.tsv @@ q.q AND ${where}
        ORDER BY rank DESC, c.id LIMIT ${CANDIDATES}`
    : [];
  const trigramRows = normalized
    ? await tx.$queryRaw<Array<{ id: string; sim: number }>>`
        SELECT c.id, word_similarity(${normalized}, c.search_text) AS sim
        FROM ${from} WHERE ${normalized} <% c.search_text AND ${where}
        ORDER BY sim DESC, c.id LIMIT ${CANDIDATES}`
    : [];
  const boostRows = query.boostControlKeys?.length
    ? await tx.$queryRaw<Array<{ id: string }>>`
        SELECT c.id FROM ${from} WHERE c.control_keys && ${query.boostControlKeys}::text[] AND ${where}
        ORDER BY c.tag_status DESC, c.ordinal LIMIT ${CANDIDATES}`
    : [];

  const relevant = new Set<string>([
    ...vectorRows.filter((r) => r.sim >= RELEVANCE.vector).map((r) => r.id),
    ...ftsRows.filter((r) => r.sim == null || r.sim >= RELEVANCE.vectorWithTextMatch).map((r) => r.id),
    ...trigramRows.filter((r) => r.sim >= RELEVANCE.trigram).map((r) => r.id),
    // When the caller asks for a control's passages, a confirmed or suggested tag is relevance enough.
    ...(query.requireControlKeys?.length ? boostRows.map((r) => r.id) : []),
  ]);
  const scores = rrf([
    vectorRows.map((r) => r.id),
    ftsRows.map((r) => r.id),
    trigramRows.map((r) => r.id),
    // Tagged chunks only help chunks that also match the question.
    boostRows.map((r) => r.id).filter((id) => relevant.has(id)),
  ]);
  const ranked = [...relevant].sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0) || a.localeCompare(b)).slice(0, limit);
  if (!ranked.length) return [];

  const rows = await tx.knowledgeChunk.findMany({
    where: { id: { in: ranked } },
    include: {
      source: { select: { code: true, title: true, publisher: true, licence: true } },
      document: { select: { title: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ranked.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [
      {
        id: r.id,
        sourceId: r.sourceId,
        documentId: r.documentId,
        sourceCode: r.source.code,
        sourceTitle: r.source.title as LocalizedText,
        publisher: (r.source.publisher as LocalizedText | null) ?? null,
        licence: r.source.licence,
        kind: r.kind,
        heading: r.heading,
        sectionPath: r.sectionPath,
        content: r.content,
        pageStart: r.pageStart,
        pageEnd: r.pageEnd,
        language: r.language,
        controlKeys: r.controlKeys,
        documentTitle: r.document.title,
        score: scores.get(id) ?? 0,
      },
    ];
  });
}

/**
 * Chunks as the model sees them. The title names the publisher so the model can tell a
 * regulator's text from the bank's or Murshid's notes; summaries are marked as such.
 */
export function toSourceDocuments(chunks: RetrievedChunk[], locale: Locale = "en"): SourceDocument[] {
  return chunks.map((c) => {
    const publisher = c.publisher ? pickText(c.publisher, locale) : "";
    const title = [
      c.kind === "summary" ? "Summary" : null,
      publisher || null,
      pickText(c.sourceTitle, locale),
      c.sectionPath || c.heading,
      c.pageStart ? `p. ${c.pageStart}${c.pageEnd && c.pageEnd !== c.pageStart ? `–${c.pageEnd}` : ""}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    return { id: c.id, title, text: c.content };
  });
}

export function sectionPathText(path: string[]): string {
  return path.join(SECTION_SEPARATOR);
}
