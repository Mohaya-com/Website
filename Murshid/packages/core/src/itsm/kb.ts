import { Prisma } from "@murshid/db";
import { isoDate, itsmRef, newId, parseItsmRef, type ItsmRecordType } from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";
import { nextNumbers } from "../tasks";
import { namesFor } from "./common";

/**
 * ITSM knowledge articles (PLAN 4.8): support how-tos and workarounds with review dates, linked
 * to incidents and problems. Separate from the compliance knowledge base of reference sources.
 */

const ArticleSchema = z.object({
  title: z.string().trim().min(3).max(300),
  body: z.string().trim().min(1).max(50_000),
  language: z.enum(["ar", "en"]).default("ar"),
  category: z.string().trim().max(60).nullable().default(null),
  status: z.enum(["draft", "published", "retired"]).default("draft"),
  reviewDate: z.iso.date().nullable().default(null),
});
export type ArticleInput = z.input<typeof ArticleSchema>;

export async function saveArticle(ctx: RequestContext, id: string | null, raw: ArticleInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.kb:manage");
  const input = ArticleSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const reviewDate = input.reviewDate ? new Date(`${input.reviewDate}T00:00:00Z`) : null;
    if (id) {
      const before = await tx.kbArticle.findUnique({ where: { id } });
      if (!before) throw new NotFoundError("Article");
      const row = await tx.kbArticle.update({
        where: { id },
        data: { ...input, reviewDate, publishedAt: input.status === "published" ? (before.publishedAt ?? at) : before.publishedAt },
      });
      return { id: row.id, number: row.number };
    }
    const number = await nextNumbers(tx, ctx.tenantId, "kb_article");
    const row = await tx.kbArticle.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        number,
        ...input,
        reviewDate,
        authorId: ctx.membershipId,
        publishedAt: input.status === "published" ? at : null,
        createdAt: at,
      },
    });
    return { id: row.id, number };
  });
}

const LINKABLE: ItsmRecordType[] = ["incident", "problem"];

export async function linkArticle(
  ctx: RequestContext,
  input: { articleId: string; recordType: ItsmRecordType; recordId: string; linked: boolean },
): Promise<void> {
  if (!LINKABLE.includes(input.recordType)) throw new ValidationError("Articles link to incidents and problems", { field: "recordType" });
  requirePermission(ctx, input.recordType === "incident" ? "itsm.incident:manage" : "itsm.problem:manage");
  await withContext(ctx, async (tx) => {
    const article = await tx.kbArticle.findUnique({ where: { id: input.articleId }, select: { id: true } });
    if (!article) throw new NotFoundError("Article");
    const exists =
      input.recordType === "incident"
        ? await tx.incident.findUnique({ where: { id: input.recordId }, select: { id: true } })
        : await tx.problem.findUnique({ where: { id: input.recordId }, select: { id: true } });
    if (!exists) throw new NotFoundError("Record");
    if (input.linked)
      await tx.kbLink.createMany({
        data: [{ tenantId: ctx.tenantId, articleId: input.articleId, recordType: input.recordType, recordId: input.recordId }],
        skipDuplicates: true,
      });
    else await tx.kbLink.deleteMany({ where: { articleId: input.articleId, recordType: input.recordType, recordId: input.recordId } });
  });
}

export interface ArticleListItem {
  id: string;
  ref: string;
  title: string;
  category: string | null;
  language: string;
  status: string;
  reviewDate: string | null;
  reviewDue: boolean;
  views: number;
  updatedAt: string;
}

/** Published articles for everyone with read access; drafts and retired ones for editors. */
export async function listArticles(
  ctx: RequestContext,
  filter: { q?: string; status?: "published" | "draft" | "retired" | "all"; reviewDue?: boolean } = {},
  now: Date = new Date(),
): Promise<ArticleListItem[]> {
  requirePermission(ctx, "itsm.kb:read");
  const editor = hasPermission(ctx, "itsm.kb:manage");
  return withContext(ctx, async (tx) => {
    const where: Prisma.KbArticleWhereInput = {};
    const status = editor ? (filter.status ?? "all") : "published";
    if (status !== "all") where.status = status;
    if (filter.reviewDue) where.reviewDate = { lte: now };
    const q = filter.q?.trim();
    if (q) {
      const ref = parseItsmRef(q);
      where.OR = [
        { title: { contains: q, mode: "insensitive" } },
        { body: { contains: q, mode: "insensitive" } },
        ...(ref?.kind === "kb_article" ? [{ number: ref.number }] : []),
      ];
    }
    const rows = await tx.kbArticle.findMany({ where, orderBy: [{ updatedAt: "desc" }], take: 200 });
    return rows.map((r) => ({
      id: r.id,
      ref: itsmRef("kb_article", r.number),
      title: r.title,
      category: r.category,
      language: r.language,
      status: r.status,
      reviewDate: r.reviewDate ? isoDate(r.reviewDate) : null,
      reviewDue: !!r.reviewDate && r.reviewDate <= now && r.status === "published",
      views: r.views,
      updatedAt: r.updatedAt.toISOString(),
    }));
  });
}

export interface ArticleDetail extends ArticleListItem {
  body: string;
  authorName: string | null;
  publishedAt: string | null;
  links: Array<{ recordType: string; id: string; ref: string; title: string }>;
  canEdit: boolean;
}

/** Reads an article and counts the view. */
export async function getArticle(ctx: RequestContext, id: string, now: Date = new Date()): Promise<ArticleDetail> {
  requirePermission(ctx, "itsm.kb:read");
  const editor = hasPermission(ctx, "itsm.kb:manage");
  return withContext(ctx, async (tx) => {
    const row = await tx.kbArticle.findUnique({ where: { id }, include: { links: true } });
    if (!row || (!editor && row.status !== "published")) throw new NotFoundError("Article");
    await tx.$executeRaw`UPDATE app.kb_article SET views = views + 1 WHERE id = ${id}::uuid`;
    const incidentIds = row.links.filter((l) => l.recordType === "incident").map((l) => l.recordId);
    const problemIds = row.links.filter((l) => l.recordType === "problem").map((l) => l.recordId);
    const [incidents, problems, names] = await Promise.all([
      hasPermission(ctx, "itsm.incident:read") && incidentIds.length
        ? tx.incident.findMany({ where: { id: { in: incidentIds } }, select: { id: true, number: true, title: true } })
        : [],
      hasPermission(ctx, "itsm.problem:read") && problemIds.length
        ? tx.problem.findMany({ where: { id: { in: problemIds } }, select: { id: true, number: true, title: true } })
        : [],
      namesFor(tx, [row.authorId], []),
    ]);
    return {
      id: row.id,
      ref: itsmRef("kb_article", row.number),
      title: row.title,
      category: row.category,
      language: row.language,
      status: row.status,
      reviewDate: row.reviewDate ? isoDate(row.reviewDate) : null,
      reviewDue: !!row.reviewDate && row.reviewDate <= now && row.status === "published",
      views: row.views + 1,
      updatedAt: row.updatedAt.toISOString(),
      body: row.body,
      authorName: row.authorId ? (names.people.get(row.authorId) ?? null) : null,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      links: [
        ...incidents.map((i) => ({ recordType: "incident", id: i.id, ref: itsmRef("incident", i.number), title: i.title })),
        ...problems.map((p) => ({ recordType: "problem", id: p.id, ref: itsmRef("problem", p.number), title: p.title })),
      ],
      canEdit: editor,
    };
  });
}

/** Published articles whose title shares words with a text (suggestions on an incident). */
export async function suggestArticles(ctx: RequestContext, text: string, limit = 5): Promise<Array<{ id: string; ref: string; title: string }>> {
  requirePermission(ctx, "itsm.kb:read");
  const words = [...new Set(text.split(/[\s،,.:;()\-/]+/).filter((w) => w.length >= 4))].slice(0, 8);
  if (!words.length) return [];
  return withContext(ctx, async (tx) => {
    const rows = await tx.kbArticle.findMany({
      where: { status: "published", OR: words.map((w) => ({ title: { contains: w, mode: "insensitive" as const } })) },
      orderBy: { views: "desc" },
      take: limit,
      select: { id: true, number: true, title: true },
    });
    return rows.map((r) => ({ id: r.id, ref: itsmRef("kb_article", r.number), title: r.title }));
  });
}
