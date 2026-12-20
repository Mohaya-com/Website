import { Prisma, type Tx } from "@murshid/db";
import {
  itsmRef,
  newId,
  nextProblemStatuses,
  OPEN_PROBLEM_STATUSES,
  parseItsmRef,
  PROBLEM_STATUSES,
  problemTransition,
  RcaSchema,
  type ProblemStatus,
  type Rca,
  type RecordFacts,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { nextNumbers } from "../tasks";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import {
  activityOf,
  actorName,
  logActivity,
  namesFor,
  OptionalTextSchema,
  ReasonSchema,
  requireGroup,
  requireMember,
  type ActivityView,
} from "./common";

/**
 * Problems and known errors (PLAN 4.3). A problem gathers related incidents, records a root-cause
 * analysis (5 whys or fishbone), and becomes a known error once a workaround exists. Publishing a
 * known error writes a knowledge article so the service desk can apply the workaround.
 */

type ProblemRow = Prisma.ProblemGetPayload<object>;

export function problemFacts(p: Pick<ProblemRow, "priority" | "status">): RecordFacts {
  return { priority: p.priority, status: p.status };
}

const ProblemInputSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: OptionalTextSchema,
  priority: z.coerce.number().int().min(1).max(4).default(3),
  groupId: z.uuid().nullable().default(null),
  assigneeId: z.uuid().nullable().default(null),
  serviceId: z.uuid().nullable().default(null),
  incidentIds: z.array(z.uuid()).max(100).default([]),
});
export type ProblemInput = z.input<typeof ProblemInputSchema>;

async function lockProblem(tx: Tx, id: string): Promise<ProblemRow> {
  await tx.$queryRaw`SELECT id FROM app.problem WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.problem.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Problem");
  return row;
}

function payload(p: Pick<ProblemRow, "id" | "number" | "title" | "priority">, extra: Record<string, unknown> = {}) {
  return { link: `/itsm/problems/${p.id}`, recordRef: itsmRef("problem", p.number), recordTitle: p.title, priority: p.priority, ...extra };
}

export async function createProblem(ctx: RequestContext, raw: ProblemInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.problem:manage");
  const input = ProblemInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.assigneeId, "assigneeId")]);
    const number = await nextNumbers(tx, ctx.tenantId, "problem");
    const row = await tx.problem.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        number,
        title: input.title,
        description: input.description,
        priority: input.priority,
        groupId: input.groupId,
        assigneeId: input.assigneeId,
        serviceId: input.serviceId,
        status: input.assigneeId ? "investigating" : "new",
        openedAt: at,
        createdById: ctx.membershipId,
        createdAt: at,
      },
    });
    if (input.incidentIds.length) await linkIncidents(tx, ctx, row.id, input.incidentIds, at);
    await logActivity(tx, ctx.tenantId, { recordType: "problem", recordId: row.id, kind: "status", data: { to: row.status }, authorId: ctx.membershipId, at });
    await tagByRules(tx, ctx.tenantId, "problem", row.id, problemFacts(row));
    if (row.assigneeId)
      await notify(tx, ctx.tenantId, {
        type: "itsm.problem_assigned",
        recipientIds: [row.assigneeId],
        actorId: ctx.membershipId,
        dedupeKey: `problem:${row.id}:assigned:${row.assigneeId}`,
        payload: payload(row, { actorName: await actorName(tx, ctx) }),
      });
    return { id: row.id, number };
  });
}

async function linkIncidents(tx: Tx, ctx: RequestContext, problemId: string, incidentIds: readonly string[], at: Date): Promise<number> {
  const incidents = await tx.incident.findMany({ where: { id: { in: [...incidentIds] } }, select: { id: true, number: true } });
  if (incidents.length !== new Set(incidentIds).size) throw new ValidationError("Unknown incident", { field: "incidentIds" });
  await tx.incident.updateMany({ where: { id: { in: incidents.map((i) => i.id) } }, data: { problemId } });
  for (const i of incidents)
    await logActivity(tx, ctx.tenantId, { recordType: "incident", recordId: i.id, kind: "update", data: { field: "problem", to: problemId }, authorId: ctx.membershipId, at });
  return incidents.length;
}

export async function linkIncidentsToProblem(ctx: RequestContext, problemId: string, incidentIds: string[]): Promise<number> {
  requirePermission(ctx, "itsm.problem:manage");
  return withContext(ctx, async (tx) => {
    await lockProblem(tx, problemId);
    return linkIncidents(tx, ctx, problemId, z.array(z.uuid()).min(1).max(100).parse(incidentIds), new Date());
  });
}

const UpdateSchema = z.object({
  title: z.string().trim().min(3).max(300).optional(),
  description: z.string().trim().max(8000).nullable().optional(),
  priority: z.coerce.number().int().min(1).max(4).optional(),
  groupId: z.uuid().nullable().optional(),
  assigneeId: z.uuid().nullable().optional(),
  rca: RcaSchema.nullable().optional(),
  rootCause: z.string().trim().max(8000).nullable().optional(),
  workaround: z.string().trim().max(8000).nullable().optional(),
  fixChangeId: z.uuid().nullable().optional(),
});
export type ProblemUpdate = z.input<typeof UpdateSchema>;

export async function updateProblem(ctx: RequestContext, id: string, raw: ProblemUpdate, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.problem:manage");
  const input = UpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockProblem(tx, id);
    if (before.status === "closed") throw new ConflictError("A closed problem can't be edited");
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.assigneeId, "assigneeId")]);
    if (input.fixChangeId) {
      const change = await tx.changeRequest.findUnique({ where: { id: input.fixChangeId }, select: { id: true } });
      if (!change) throw new ValidationError("Unknown change", { field: "fixChangeId" });
    }
    const { rca, ...rest } = input;
    const row = await tx.problem.update({
      where: { id },
      data: {
        ...rest,
        ...(rca !== undefined ? { rca: rca === null ? Prisma.DbNull : (rca as object), rcaMethod: rca?.method ?? null } : {}),
      },
    });
    if (rca !== undefined)
      await logActivity(tx, ctx.tenantId, { recordType: "problem", recordId: id, kind: "update", data: { field: "rca", method: rca?.method ?? null }, authorId: ctx.membershipId, at });
    if (input.assigneeId && input.assigneeId !== before.assigneeId)
      await notify(tx, ctx.tenantId, {
        type: "itsm.problem_assigned",
        recipientIds: [input.assigneeId],
        actorId: ctx.membershipId,
        dedupeKey: `problem:${id}:assigned:${input.assigneeId}`,
        payload: payload(row, { actorName: await actorName(tx, ctx) }),
      });
    await tagByRules(tx, ctx.tenantId, "problem", id, problemFacts(row));
  });
}

const MoveSchema = z.object({
  to: z.enum(PROBLEM_STATUSES),
  reason: z.string().trim().max(2000).optional(),
  workaround: z.string().trim().max(8000).optional(),
  rootCause: z.string().trim().max(8000).optional(),
});

/** Moves a problem; becoming a known error drafts the known-error record from the workaround. */
export async function moveProblem(ctx: RequestContext, id: string, raw: z.input<typeof MoveSchema>, at: Date = new Date()): Promise<ProblemStatus> {
  requirePermission(ctx, "itsm.problem:manage");
  const input = MoveSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const before = await lockProblem(tx, id);
    const from = before.status as ProblemStatus;
    const rule = problemTransition(from, input.to);
    if (!rule) throw new ConflictError(`A problem can't move from ${from} to ${input.to}`);
    if (rule.reason && !ReasonSchema.safeParse(input.reason ?? "").success)
      throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
    const workaround = input.workaround || before.workaround;
    const rootCause = input.rootCause || before.rootCause;
    if (rule.workaround && !workaround) throw new ValidationError("Record the workaround first", { field: "workaround" });
    if (rule.rootCause && !rootCause) throw new ValidationError("Record the root cause first", { field: "rootCause" });
    let assigneeId = before.assigneeId;
    if (rule.assignee && !assigneeId) assigneeId = ctx.membershipId;
    const row = await tx.problem.update({
      where: { id },
      data: {
        status: input.to,
        assigneeId,
        workaround,
        rootCause,
        ...(input.to === "resolved" ? { resolvedAt: at } : {}),
        ...(input.to === "closed" ? { closedAt: at } : {}),
        ...(from === "resolved" && input.to === "investigating" ? { resolvedAt: null } : {}),
      },
    });
    if (input.to === "known_error") {
      const existing = await tx.knownError.findFirst({ where: { problemId: id, status: { not: "retired" } } });
      if (!existing) {
        const number = await nextNumbers(tx, ctx.tenantId, "known_error");
        await tx.knownError.create({
          data: {
            id: newId(),
            tenantId: ctx.tenantId,
            number,
            problemId: id,
            title: row.title,
            symptoms: row.description ?? row.title,
            workaround: workaround!,
            createdById: ctx.membershipId,
            createdAt: at,
          },
        });
      }
    }
    await logActivity(tx, ctx.tenantId, {
      recordType: "problem",
      recordId: id,
      kind: "status",
      body: input.reason ?? null,
      data: { from, to: input.to },
      authorId: ctx.membershipId,
      at,
    });
    await tagByRules(tx, ctx.tenantId, "problem", id, problemFacts(row));
    return input.to;
  });
}

const KnownErrorSchema = z.object({
  title: z.string().trim().min(3).max(300),
  symptoms: z.string().trim().min(1).max(8000),
  workaround: z.string().trim().min(1).max(8000),
});

export async function updateKnownError(ctx: RequestContext, id: string, raw: z.input<typeof KnownErrorSchema>): Promise<void> {
  requirePermission(ctx, "itsm.problem:manage");
  const input = KnownErrorSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const ke = await tx.knownError.findUnique({ where: { id } });
    if (!ke) throw new NotFoundError("Known error");
    if (ke.status === "retired") throw new ConflictError("A retired known error can't be edited");
    await tx.knownError.update({ where: { id }, data: input });
  });
}

/**
 * Publishes a known error: writes (or refreshes) a published knowledge article with the
 * symptoms and workaround, linked to the problem.
 */
export async function publishKnownError(ctx: RequestContext, id: string, at: Date = new Date()): Promise<{ articleId: string }> {
  requirePermission(ctx, "itsm.problem:manage");
  requirePermission(ctx, "itsm.kb:manage");
  return withContext(ctx, async (tx) => {
    const ke = await tx.knownError.findUnique({ where: { id }, include: { problem: { select: { id: true, number: true } } } });
    if (!ke) throw new NotFoundError("Known error");
    if (ke.status === "retired") throw new ConflictError("A retired known error can't be published");
    const ar = ctx.settings.defaultLocale === "ar";
    const body = ar
      ? `## الأعراض\n\n${ke.symptoms}\n\n## الحل المؤقت\n\n${ke.workaround}\n\nمصدر: ${itsmRef("problem", ke.problem.number)}`
      : `## Symptoms\n\n${ke.symptoms}\n\n## Workaround\n\n${ke.workaround}\n\nSource: ${itsmRef("problem", ke.problem.number)}`;
    let articleId = ke.articleId;
    if (articleId) {
      await tx.kbArticle.update({ where: { id: articleId }, data: { title: ke.title, body, status: "published", publishedAt: at } });
    } else {
      articleId = newId();
      const number = await nextNumbers(tx, ctx.tenantId, "kb_article");
      await tx.kbArticle.create({
        data: {
          id: articleId,
          tenantId: ctx.tenantId,
          number,
          title: ke.title,
          body,
          language: ctx.settings.defaultLocale,
          category: "known_error",
          status: "published",
          authorId: ctx.membershipId,
          publishedAt: at,
          reviewDate: new Date(at.getTime() + 180 * 86_400_000),
          createdAt: at,
        },
      });
      await tx.kbLink.create({ data: { tenantId: ctx.tenantId, articleId, recordType: "problem", recordId: ke.problemId } });
    }
    await tx.knownError.update({ where: { id }, data: { status: "published", publishedAt: ke.publishedAt ?? at, articleId } });
    await logActivity(tx, ctx.tenantId, {
      recordType: "problem",
      recordId: ke.problemId,
      kind: "update",
      data: { field: "known_error", event: "published", ref: itsmRef("known_error", ke.number) },
      authorId: ctx.membershipId,
      at,
    });
    return { articleId };
  });
}

export async function retireKnownError(ctx: RequestContext, id: string): Promise<void> {
  requirePermission(ctx, "itsm.problem:manage");
  await withContext(ctx, async (tx) => {
    const ke = await tx.knownError.findUnique({ where: { id } });
    if (!ke) throw new NotFoundError("Known error");
    await tx.knownError.update({ where: { id }, data: { status: "retired" } });
    if (ke.articleId) await tx.kbArticle.update({ where: { id: ke.articleId }, data: { status: "retired" } });
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface ProblemListItem {
  id: string;
  ref: string;
  title: string;
  priority: number;
  status: ProblemStatus;
  incidents: number;
  assigneeName: string | null;
  openedAt: string;
  ageDays: number;
}

export async function listProblems(
  ctx: RequestContext,
  filter: { status?: "open" | "all" | ProblemStatus; q?: string } = {},
  now: Date = new Date(),
): Promise<ProblemListItem[]> {
  requirePermission(ctx, "itsm.problem:read");
  return withContext(ctx, async (tx) => {
    const where: Prisma.ProblemWhereInput = {};
    if (!filter.status || filter.status === "open") where.status = { in: [...OPEN_PROBLEM_STATUSES] };
    else if (filter.status !== "all") where.status = filter.status;
    const q = filter.q?.trim();
    if (q) {
      const ref = parseItsmRef(q);
      where.OR = [{ title: { contains: q, mode: "insensitive" } }, ...(ref?.kind === "problem" ? [{ number: ref.number }] : [])];
    }
    const rows = await tx.problem.findMany({
      where,
      orderBy: [{ priority: "asc" }, { openedAt: "desc" }],
      take: 200,
      include: { _count: { select: { incidents: true } } },
    });
    const names = await namesFor(tx, rows.map((r) => r.assigneeId), []);
    return rows.map((r) => ({
      id: r.id,
      ref: itsmRef("problem", r.number),
      title: r.title,
      priority: r.priority,
      status: r.status as ProblemStatus,
      incidents: r._count.incidents,
      assigneeName: r.assigneeId ? (names.people.get(r.assigneeId) ?? null) : null,
      openedAt: r.openedAt.toISOString(),
      ageDays: Math.floor((now.getTime() - r.openedAt.getTime()) / 86_400_000),
    }));
  });
}

export interface ProblemDetail {
  id: string;
  ref: string;
  title: string;
  description: string | null;
  priority: number;
  status: ProblemStatus;
  group: { id: string; name: { ar: string; en: string } } | null;
  assignee: { id: string; name: string } | null;
  rca: Rca | null;
  rootCause: string | null;
  workaround: string | null;
  fixChange: { id: string; ref: string; title: string; status: string } | null;
  incidents: Array<{ id: string; ref: string; title: string; priority: number; status: string; openedAt: string }>;
  knownErrors: Array<{ id: string; ref: string; title: string; symptoms: string; workaround: string; status: string; articleId: string | null }>;
  openedAt: string;
  resolvedAt: string | null;
  activity: ActivityView[];
  tags: ControlTagView[];
  next: ProblemStatus[];
  canManage: boolean;
}

export async function getProblem(ctx: RequestContext, id: string): Promise<ProblemDetail> {
  requirePermission(ctx, "itsm.problem:read");
  return withContext(ctx, async (tx) => {
    const row = await tx.problem.findUnique({
      where: { id },
      include: {
        incidents: { select: { id: true, number: true, title: true, priority: true, status: true, openedAt: true }, orderBy: { openedAt: "desc" } },
        knownErrors: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!row) throw new NotFoundError("Problem");
    const [names, fix, activity, tags] = await Promise.all([
      namesFor(tx, [row.assigneeId], [row.groupId]),
      row.fixChangeId ? tx.changeRequest.findUnique({ where: { id: row.fixChangeId }, select: { id: true, number: true, title: true, status: true } }) : null,
      activityOf(tx, "problem", id),
      tagsOf(tx, "problem", id),
    ]);
    const canManage = hasPermission(ctx, "itsm.problem:manage");
    const group = row.groupId ? names.groups.get(row.groupId) : undefined;
    return {
      id: row.id,
      ref: itsmRef("problem", row.number),
      title: row.title,
      description: row.description,
      priority: row.priority,
      status: row.status as ProblemStatus,
      group: row.groupId && group ? { id: row.groupId, name: group.name } : null,
      assignee: row.assigneeId ? { id: row.assigneeId, name: names.people.get(row.assigneeId) ?? "" } : null,
      rca: (row.rca as Rca | null) ?? null,
      rootCause: row.rootCause,
      workaround: row.workaround,
      fixChange: fix ? { id: fix.id, ref: itsmRef("change", fix.number), title: fix.title, status: fix.status } : null,
      incidents: row.incidents.map((i) => ({ id: i.id, ref: itsmRef("incident", i.number), title: i.title, priority: i.priority, status: i.status, openedAt: i.openedAt.toISOString() })),
      knownErrors: row.knownErrors.map((k) => ({
        id: k.id,
        ref: itsmRef("known_error", k.number),
        title: k.title,
        symptoms: k.symptoms,
        workaround: k.workaround,
        status: k.status,
        articleId: k.articleId,
      })),
      openedAt: row.openedAt.toISOString(),
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      activity,
      tags,
      next: canManage ? nextProblemStatuses(row.status as ProblemStatus) : [],
      canManage,
    };
  });
}
