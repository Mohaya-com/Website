import { roadmapGeneration, type RoadmapControlBrief, type RoadmapDraft } from "@murshid/ai/prompts";
import { Prisma, type Tx } from "@murshid/db";
import { lt, newId, pickText, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { recordAiDecision, runStructured } from "../ai";
import {
  cancelApprovalRequests,
  createApprovalRequest,
  latestRequestFor,
  recordDecision,
  type ApprovalRequestView,
  type DecisionInput,
  type DecisionOutcome,
} from "../approvals";
import { liveControls } from "../assessment";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { retrieve, toSourceDocuments } from "../knowledge";
import {
  draftProblems,
  effortDays,
  monthEnd,
  monthsBetween,
  monthStart,
  quadrants,
  quickWinImpact,
  quickWinScore,
  uncoveredControls,
  type Quadrant,
} from "./rank";

/**
 * Goals, roadmaps and quick wins (PLAN 2.8). The AI drafts a roadmap from the live maturity of
 * the goal's controls; a consultant edits the draft; the roadmap is approved through the
 * approval engine. Every version is kept; approving one supersedes the previous approved one.
 */

const MIN_MONTHS = 3;
const MAX_MONTHS = 36;

const TextSchema = z.object({ ar: z.string().trim().max(500), en: z.string().trim().max(500) });
const RequiredTextSchema = TextSchema.refine((t) => t.ar || t.en, "Text is required");
const LongTextSchema = z.object({ ar: z.string().trim().max(4000), en: z.string().trim().max(4000) });

// ---------------------------------------------------------------------------------------------
// Goals

export const GoalSchema = z.object({
  frameworkIds: z.array(z.uuid()).min(1).max(5),
  statement: RequiredTextSchema,
  targetLevel: z.number().int().min(1).max(5),
  deadline: z.iso.date(),
});
export type GoalInput = z.input<typeof GoalSchema>;

export async function createGoal(ctx: RequestContext, raw: GoalInput): Promise<string> {
  requirePermission(ctx, "roadmap:manage");
  const input = GoalSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const found = await tx.framework.count({ where: { id: { in: input.frameworkIds } } });
    if (found !== new Set(input.frameworkIds).size) throw new NotFoundError("Framework");
    const id = newId();
    await tx.goal.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        frameworkIds: [...new Set(input.frameworkIds)],
        statement: input.statement,
        targetLevel: input.targetLevel,
        deadline: new Date(`${input.deadline}T00:00:00Z`),
        createdById: ctx.membershipId,
      },
    });
    return id;
  });
}

export interface GoalView {
  id: string;
  statement: LocalizedText;
  targetLevel: number;
  deadline: Date;
  frameworks: Array<{ id: string; code: string; name: LocalizedText }>;
  roadmaps: Array<{ id: string; version: number; status: string; approvedAt: Date | null; createdAt: Date }>;
  createdAt: Date;
}

export async function listGoals(ctx: RequestContext): Promise<GoalView[]> {
  requirePermission(ctx, "roadmap:read");
  return withContext(ctx, async (tx) => {
    const goals = await tx.goal.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        roadmaps: {
          orderBy: { version: "desc" },
          select: { id: true, version: true, status: true, approvedAt: true, createdAt: true },
        },
      },
    });
    const frameworks = await tx.framework.findMany({
      where: { id: { in: [...new Set(goals.flatMap((g) => g.frameworkIds))] } },
      select: { id: true, code: true, name: true },
    });
    const byId = new Map(frameworks.map((f) => [f.id, { ...f, name: f.name as LocalizedText }]));
    return goals.map((g) => ({
      id: g.id,
      statement: g.statement as LocalizedText,
      targetLevel: g.targetLevel,
      deadline: g.deadline,
      frameworks: g.frameworkIds.map((id) => byId.get(id)).filter((f): f is NonNullable<typeof f> => !!f),
      roadmaps: g.roadmaps,
      createdAt: g.createdAt,
    }));
  });
}

// ---------------------------------------------------------------------------------------------
// Roadmap generation

interface ScopeControl {
  controlId: string;
  /** The code the model sees: the control code, prefixed by the framework code when the goal spans several. */
  key: string;
  code: string;
  frameworkCode: string;
  domainCode: string;
  title: string;
  current: number | null;
  target: number;
  gaps: string[];
}

async function goalScope(tx: Tx, ctx: RequestContext, goal: { frameworkIds: string[]; targetLevel: number }) {
  const frameworks = await tx.framework.findMany({
    where: { id: { in: goal.frameworkIds } },
    select: { id: true, code: true, name: true },
  });
  const prefix = frameworks.length > 1;
  const controls: ScopeControl[] = [];
  for (const f of frameworks) {
    const live = new Map((await liveControls(tx, ctx.settings, f.id)).map((c) => [c.controlId, c]));
    const rows = await tx.control.findMany({
      where: { frameworkId: f.id },
      orderBy: { sortOrder: "asc" },
      select: { id: true, code: true, title: true, domain: { select: { code: true } } },
    });
    const latest = await tx.controlAssessment.findMany({
      where: { controlId: { in: rows.map((r) => r.id) }, aiGaps: { not: Prisma.DbNull } },
      orderBy: { updatedAt: "desc" },
      select: { controlId: true, aiGaps: true },
    });
    const gapsOf = new Map<string, string[]>();
    for (const l of latest) {
      if (gapsOf.has(l.controlId)) continue;
      const gaps = (l.aiGaps as { gaps?: LocalizedText[] } | null)?.gaps ?? [];
      gapsOf.set(l.controlId, gaps.map((g) => pickText(g, "en")).filter(Boolean).slice(0, 4));
    }
    for (const r of rows) {
      controls.push({
        controlId: r.id,
        key: prefix ? `${f.code}:${r.code}` : r.code,
        code: r.code,
        frameworkCode: f.code,
        domainCode: r.domain.code,
        title: pickText(r.title as LocalizedText, "en"),
        current: live.get(r.id)?.level ?? null,
        target: Math.max(goal.targetLevel, 0),
        gaps: gapsOf.get(r.id) ?? [],
      });
    }
  }
  return { frameworks, controls };
}

export const GenerateRoadmapSchema = z.object({
  startDate: z.iso.date().optional(),
});

/** Drafts a new roadmap version for a goal with the AI. Returns the new roadmap's id. */
export async function generateRoadmap(
  ctx: RequestContext,
  goalId: string,
  raw: z.input<typeof GenerateRoadmapSchema> = {},
): Promise<string> {
  requirePermission(ctx, "roadmap:manage");
  const options = GenerateRoadmapSchema.parse(raw);
  const start = options.startDate ? new Date(`${options.startDate}T00:00:00Z`) : firstOfNextMonth(new Date());

  const { goal, frameworks, controls, chunks } = await withContext(ctx, async (tx) => {
    const goal = await tx.goal.findUnique({ where: { id: goalId } });
    if (!goal) throw new NotFoundError("Goal");
    const { frameworks, controls } = await goalScope(tx, ctx, goal);
    if (!controls.length) throw new ValidationError("The goal's frameworks have no controls");
    const chunks = await retrieve(tx, {
      text: `${pickText(goal.statement as LocalizedText, "en")} maturity roadmap policies procedures monitoring`,
      frameworkCodes: frameworks.map((f) => f.code),
      limit: 6,
    });
    return { goal, frameworks, controls, chunks };
  });
  if (goal.deadline <= start) throw new ValidationError("The goal's deadline is before the roadmap starts");
  const months = Math.min(MAX_MONTHS, monthsBetween(start, goal.deadline));
  if (months < MIN_MONTHS) throw new ValidationError(`A roadmap needs at least ${MIN_MONTHS} months before the deadline`);

  const known = new Set(controls.map((c) => c.key));
  const briefs: RoadmapControlBrief[] = controls.map((c) => ({
    code: c.key,
    title: c.title,
    domain: c.domainCode,
    currentLevel: c.current,
    targetLevel: c.target,
    gaps: c.gaps,
  }));
  const run = await runStructured(
    ctx,
    roadmapGeneration,
    {
      frameworkName: frameworks.map((f) => pickText(f.name as LocalizedText, "en")).join(" + "),
      goal: pickText(goal.statement as LocalizedText, "en"),
      months,
      targetLevel: goal.targetLevel,
      controls: briefs,
      documents: toSourceDocuments(chunks),
    },
    (draft) => draftProblems(draft, known, months),
  );

  return withContext(ctx, (tx) => saveDraft(tx, ctx, { goalId, start, controls, draft: run.data, interactionId: run.interactionId }));
}

function firstOfNextMonth(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

async function saveDraft(
  tx: Tx,
  ctx: RequestContext,
  input: { goalId: string; start: Date; controls: ScopeControl[]; draft: RoadmapDraft; interactionId: string },
): Promise<string> {
  const { draft, start } = input;
  const byKey = new Map(input.controls.map((c) => [c.key, c]));
  const ids = (codes: readonly string[]) => [...new Set(codes.map((k) => byKey.get(k)?.controlId).filter((x): x is string => !!x))];
  const fwCodes = (codes: readonly string[]) => [...new Set(codes.map((k) => byKey.get(k)?.frameworkCode).filter((x): x is string => !!x))];

  const last = await tx.roadmap.findFirst({ where: { goalId: input.goalId }, orderBy: { version: "desc" }, select: { version: true } });
  const roadmapId = newId();
  await tx.roadmap.create({
    data: {
      id: roadmapId,
      tenantId: ctx.tenantId,
      goalId: input.goalId,
      version: (last?.version ?? 0) + 1,
      summary: draft.summary,
      aiInteractionId: input.interactionId,
      createdById: ctx.membershipId,
    },
  });

  const itemIds = new Map(draft.phases.flatMap((p) => p.items.map((i) => [i.key, newId()] as const)));
  let itemOrder = 0;
  for (const [n, phase] of draft.phases.entries()) {
    const phaseId = newId();
    await tx.roadmapPhase.create({
      data: {
        id: phaseId,
        tenantId: ctx.tenantId,
        roadmapId,
        sortOrder: n,
        name: phase.name,
        startDate: monthStart(start, phase.startMonth),
        endDate: monthEnd(start, phase.endMonth),
        gateCriteria: [phase.gateCriteria],
      },
    });
    const milestones = [...phase.milestones].sort((a, b) => a.month - b.month);
    if (!milestones.length) {
      milestones.push({
        title: lt(`اكتمال المرحلة: ${phase.name.ar}`, `Phase complete: ${phase.name.en}`),
        month: phase.endMonth,
        targetLevels: phase.items.flatMap((i) => i.controlCodes.map((controlCode) => ({ controlCode, level: i.targetLevel }))),
      });
    }
    const milestoneIds: string[] = [];
    for (const [m, milestone] of milestones.entries()) {
      const id = newId();
      milestoneIds.push(id);
      const targetLevels: Record<string, number> = {};
      for (const t of milestone.targetLevels) {
        const c = byKey.get(t.controlCode);
        if (c) targetLevels[c.controlId] = Math.max(targetLevels[c.controlId] ?? 0, t.level);
      }
      await tx.milestone.create({
        data: {
          id,
          tenantId: ctx.tenantId,
          phaseId,
          sortOrder: m,
          title: milestone.title,
          dueDate: monthEnd(start, milestone.month),
          targetLevels,
        },
      });
    }
    // Items finish by the phase's last milestone.
    const milestoneId = milestoneIds[milestoneIds.length - 1]!;
    for (const item of phase.items) {
      await tx.roadmapItem.create({
        data: {
          id: itemIds.get(item.key)!,
          tenantId: ctx.tenantId,
          milestoneId,
          sortOrder: itemOrder++,
          title: item.title,
          description: item.description,
          controlIds: ids(item.controlCodes),
          targetLevel: item.targetLevel,
          effortDays: item.effortDays,
          dependsOnIds: item.dependsOn.map((k) => itemIds.get(k)).filter((x): x is string => !!x && x !== itemIds.get(item.key)),
          requiredEvidence: item.requiredEvidence,
          frameworkCodes: fwCodes(item.controlCodes),
          sourceChunkIds: [],
        },
      });
    }
  }

  for (const q of draft.quickWins) {
    const controls = q.controlCodes.map((k) => byKey.get(k)).filter((c): c is ScopeControl => !!c);
    const impact = quickWinImpact(controls);
    if (impact <= 0) continue; // Already at target: not a win.
    const effort = effortDays(q.effort);
    await tx.quickWin.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        roadmapId,
        title: q.title,
        description: q.description,
        controlIds: ids(q.controlCodes),
        impact,
        effort,
        score: quickWinScore(impact, effort),
        frameworkCodes: fwCodes(q.controlCodes),
      },
    });
  }
  return roadmapId;
}

// ---------------------------------------------------------------------------------------------
// Roadmap view

export interface ControlRef {
  id: string;
  code: string;
  frameworkCode: string;
}

export interface RoadmapItemView {
  id: string;
  title: LocalizedText;
  description: LocalizedText | null;
  controls: ControlRef[];
  targetLevel: number;
  effortDays: number;
  dependsOn: Array<{ id: string; title: LocalizedText }>;
  requiredEvidence: LocalizedText[];
}

export interface RoadmapView {
  id: string;
  goalId: string;
  version: number;
  status: "draft" | "proposed" | "approved" | "active" | "superseded";
  summary: LocalizedText | null;
  approvedAt: Date | null;
  createdAt: Date;
  aiGenerated: boolean;
  goal: { statement: LocalizedText; targetLevel: number; deadline: Date };
  phases: Array<{
    id: string;
    name: LocalizedText;
    startDate: Date;
    endDate: Date;
    gateCriteria: LocalizedText[];
    milestones: Array<{
      id: string;
      title: LocalizedText;
      dueDate: Date;
      targetLevels: Array<ControlRef & { level: number }>;
      items: RoadmapItemView[];
    }>;
  }>;
  quickWins: Array<{
    id: string;
    title: LocalizedText;
    description: LocalizedText | null;
    controls: ControlRef[];
    impact: number;
    effort: number;
    score: number;
    quadrant: Quadrant;
  }>;
  uncovered: Array<ControlRef & { current: number | null; target: number }>;
  totals: { items: number; effortDays: number };
  approval: ApprovalRequestView | null;
  canEdit: boolean;
  canSubmit: boolean;
  canWithdraw: boolean;
}

export async function getRoadmap(ctx: RequestContext, roadmapId: string): Promise<RoadmapView> {
  requirePermission(ctx, "roadmap:read");
  return withContext(ctx, async (tx) => {
    const roadmap = await tx.roadmap.findUnique({
      where: { id: roadmapId },
      include: {
        goal: true,
        phases: {
          orderBy: { sortOrder: "asc" },
          include: { milestones: { orderBy: { sortOrder: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } } } } },
        },
        quickWins: { orderBy: { score: "desc" } },
      },
    });
    if (!roadmap) throw new NotFoundError("Roadmap");
    const { controls } = await goalScope(tx, ctx, roadmap.goal);
    const refOf = new Map(controls.map((c) => [c.controlId, { id: c.controlId, code: c.code, frameworkCode: c.frameworkCode }]));
    const refs = (ids: readonly string[]) => ids.map((id) => refOf.get(id)).filter((r): r is ControlRef => !!r);
    const items = roadmap.phases.flatMap((p) => p.milestones.flatMap((m) => m.items));
    const titleOf = new Map(items.map((i) => [i.id, i.title as LocalizedText]));
    const covered = new Set(items.flatMap((i) => i.controlIds));
    const manage = hasPermission(ctx, "roadmap:manage");
    const approval = await latestRequestFor(tx, ctx, "roadmap", roadmap.id);

    return {
      id: roadmap.id,
      goalId: roadmap.goalId,
      version: roadmap.version,
      status: roadmap.status,
      summary: roadmap.summary as LocalizedText | null,
      approvedAt: roadmap.approvedAt,
      createdAt: roadmap.createdAt,
      aiGenerated: !!roadmap.aiInteractionId,
      goal: {
        statement: roadmap.goal.statement as LocalizedText,
        targetLevel: roadmap.goal.targetLevel,
        deadline: roadmap.goal.deadline,
      },
      phases: roadmap.phases.map((p) => ({
        id: p.id,
        name: p.name as LocalizedText,
        startDate: p.startDate,
        endDate: p.endDate,
        gateCriteria: p.gateCriteria as LocalizedText[],
        milestones: p.milestones.map((m) => ({
          id: m.id,
          title: m.title as LocalizedText,
          dueDate: m.dueDate,
          targetLevels: Object.entries(m.targetLevels as Record<string, number>)
            .map(([id, level]) => (refOf.has(id) ? { ...refOf.get(id)!, level } : null))
            .filter((t): t is ControlRef & { level: number } => !!t),
          items: m.items.map((i) => ({
            id: i.id,
            title: i.title as LocalizedText,
            description: i.description as LocalizedText | null,
            controls: refs(i.controlIds),
            targetLevel: i.targetLevel,
            effortDays: i.effortDays,
            dependsOn: i.dependsOnIds.filter((d) => titleOf.has(d)).map((d) => ({ id: d, title: titleOf.get(d)! })),
            requiredEvidence: i.requiredEvidence as LocalizedText[],
          })),
        })),
      })),
      quickWins: quadrants(
        roadmap.quickWins.map((q) => ({
          id: q.id,
          title: q.title as LocalizedText,
          description: q.description as LocalizedText | null,
          controls: refs(q.controlIds),
          impact: q.impact,
          effort: q.effort,
          score: q.score,
        })),
      ),
      uncovered: uncoveredControls(
        controls.map((c) => ({ ...c, code: c.key })),
        new Set(controls.filter((c) => covered.has(c.controlId)).map((c) => c.key)),
      ).map((c) => ({ id: c.controlId, code: refOf.get(c.controlId)!.code, frameworkCode: c.frameworkCode, current: c.current, target: c.target })),
      totals: { items: items.length, effortDays: items.reduce((s, i) => s + i.effortDays, 0) },
      approval,
      canEdit: manage && roadmap.status === "draft",
      canSubmit: manage && roadmap.status === "draft" && items.length > 0,
      canWithdraw: manage && roadmap.status === "proposed",
    };
  });
}

export async function listRoadmaps(ctx: RequestContext, goalId: string) {
  requirePermission(ctx, "roadmap:read");
  return withContext(ctx, (tx) =>
    tx.roadmap.findMany({
      where: { goalId },
      orderBy: { version: "desc" },
      select: { id: true, version: true, status: true, approvedAt: true, createdAt: true },
    }),
  );
}

/** The approved (or active) roadmap of each goal: the plan the bank is executing. */
export async function currentRoadmapId(ctx: RequestContext, goalId: string): Promise<string | null> {
  requirePermission(ctx, "roadmap:read");
  return withContext(ctx, async (tx) => {
    const r = await tx.roadmap.findFirst({
      where: { goalId, status: { in: ["approved", "active"] } },
      orderBy: { version: "desc" },
      select: { id: true },
    });
    return r?.id ?? null;
  });
}

// ---------------------------------------------------------------------------------------------
// Editing a draft

async function loadDraft(tx: Tx, roadmapId: string) {
  const roadmap = await tx.roadmap.findUnique({ where: { id: roadmapId } });
  if (!roadmap) throw new NotFoundError("Roadmap");
  if (roadmap.status !== "draft") throw new ConflictError("Only a draft roadmap can be edited");
  return roadmap;
}

/** Editing an AI draft marks the AI output as modified by a person. */
async function markModified(tx: Tx, ctx: RequestContext, roadmap: { aiInteractionId: string | null }) {
  if (roadmap.aiInteractionId) await recordAiDecision(tx, ctx, roadmap.aiInteractionId, "modified");
}

export const RoadmapItemUpdateSchema = z.object({
  title: RequiredTextSchema.optional(),
  description: LongTextSchema.nullable().optional(),
  targetLevel: z.number().int().min(1).max(5).optional(),
  effortDays: z.number().int().min(1).max(400).optional(),
  requiredEvidence: z.array(RequiredTextSchema).max(10).optional(),
});
export type RoadmapItemUpdate = z.input<typeof RoadmapItemUpdateSchema>;

export async function updateRoadmapItem(ctx: RequestContext, itemId: string, raw: RoadmapItemUpdate): Promise<void> {
  requirePermission(ctx, "roadmap:manage");
  const input = RoadmapItemUpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const item = await tx.roadmapItem.findUnique({
      where: { id: itemId },
      select: { id: true, milestone: { select: { phase: { select: { roadmapId: true } } } } },
    });
    if (!item) throw new NotFoundError("Roadmap item");
    const roadmap = await loadDraft(tx, item.milestone.phase.roadmapId);
    await tx.roadmapItem.update({
      where: { id: itemId },
      data: {
        ...(input.title ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description ?? undefined } : {}),
        ...(input.targetLevel ? { targetLevel: input.targetLevel } : {}),
        ...(input.effortDays ? { effortDays: input.effortDays } : {}),
        ...(input.requiredEvidence ? { requiredEvidence: input.requiredEvidence } : {}),
      },
    });
    await markModified(tx, ctx, roadmap);
  });
}

export async function deleteRoadmapItem(ctx: RequestContext, itemId: string): Promise<void> {
  requirePermission(ctx, "roadmap:manage");
  await withContext(ctx, async (tx) => {
    const item = await tx.roadmapItem.findUnique({
      where: { id: itemId },
      select: { id: true, milestone: { select: { phase: { select: { roadmapId: true } } } } },
    });
    if (!item) throw new NotFoundError("Roadmap item");
    const roadmap = await loadDraft(tx, item.milestone.phase.roadmapId);
    const dependents = await tx.roadmapItem.findMany({
      where: { dependsOnIds: { has: itemId } },
      select: { id: true, dependsOnIds: true },
    });
    for (const d of dependents)
      await tx.roadmapItem.update({ where: { id: d.id }, data: { dependsOnIds: d.dependsOnIds.filter((x) => x !== itemId) } });
    await tx.roadmapItem.delete({ where: { id: itemId } });
    await markModified(tx, ctx, roadmap);
  });
}

export const QuickWinUpdateSchema = z.object({
  title: RequiredTextSchema.optional(),
  description: LongTextSchema.nullable().optional(),
  effortDays: z.number().min(0.5).max(400).optional(),
});
export type QuickWinUpdate = z.input<typeof QuickWinUpdateSchema>;

export async function updateQuickWin(ctx: RequestContext, quickWinId: string, raw: QuickWinUpdate): Promise<void> {
  requirePermission(ctx, "roadmap:manage");
  const input = QuickWinUpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const win = await tx.quickWin.findUnique({ where: { id: quickWinId } });
    if (!win) throw new NotFoundError("Quick win");
    const roadmap = await loadDraft(tx, win.roadmapId);
    const effort = input.effortDays ?? win.effort;
    await tx.quickWin.update({
      where: { id: quickWinId },
      data: {
        ...(input.title ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description ?? undefined } : {}),
        effort,
        score: quickWinScore(win.impact, effort),
      },
    });
    await markModified(tx, ctx, roadmap);
  });
}

export async function deleteQuickWin(ctx: RequestContext, quickWinId: string): Promise<void> {
  requirePermission(ctx, "roadmap:manage");
  await withContext(ctx, async (tx) => {
    const win = await tx.quickWin.findUnique({ where: { id: quickWinId } });
    if (!win) throw new NotFoundError("Quick win");
    const roadmap = await loadDraft(tx, win.roadmapId);
    await tx.quickWin.delete({ where: { id: quickWinId } });
    await markModified(tx, ctx, roadmap);
  });
}

// ---------------------------------------------------------------------------------------------
// Submission and approval

/** Proposes a draft for approval. An AI draft nobody edited counts as accepted as generated. */
export async function submitRoadmap(ctx: RequestContext, roadmapId: string): Promise<string> {
  requirePermission(ctx, "roadmap:manage");
  return withContext(
    ctx,
    async (tx) => {
      const roadmap = await loadDraft(tx, roadmapId);
      const goal = await tx.goal.findUniqueOrThrow({ where: { id: roadmap.goalId } });
      const items = await tx.roadmapItem.count({ where: { milestone: { phase: { roadmapId } } } });
      if (!items) throw new ValidationError("A roadmap needs at least one work item before it is submitted");
      // A newer version replaces any version of the same goal still waiting for approval: that
      // one goes back to draft and its request is cancelled, so approvers see one proposal.
      const competing = await tx.roadmap.findMany({
        where: { goalId: roadmap.goalId, id: { not: roadmapId }, status: "proposed" },
        select: { id: true },
      });
      for (const other of competing) {
        await cancelApprovalRequests(tx, "roadmap", other.id);
        await tx.roadmap.update({ where: { id: other.id }, data: { status: "draft" } });
      }
      const statement = goal.statement as LocalizedText;
      const request = await createApprovalRequest(tx, ctx, {
        subjectType: "roadmap",
        subjectId: roadmapId,
        title: lt(
          `خارطة الطريق، الإصدار ${roadmap.version}: ${statement.ar || statement.en}`,
          `Roadmap v${roadmap.version}: ${statement.en || statement.ar}`,
        ),
      });
      await tx.roadmap.update({ where: { id: roadmapId }, data: { status: "proposed", approvalRequestId: request.id } });
      if (roadmap.aiInteractionId) {
        const ai = await tx.aiInteraction.findUnique({ where: { id: roadmap.aiInteractionId }, select: { humanDecision: true } });
        if (ai && !ai.humanDecision) await recordAiDecision(tx, ctx, roadmap.aiInteractionId, "accepted");
      }
      return request.id;
    },
    { reason: "Roadmap submitted for approval" },
  );
}

/** Takes a proposed roadmap back to draft and cancels its approval request. */
export async function withdrawRoadmap(ctx: RequestContext, roadmapId: string): Promise<void> {
  requirePermission(ctx, "roadmap:manage");
  await withContext(
    ctx,
    async (tx) => {
      const roadmap = await tx.roadmap.findUnique({ where: { id: roadmapId } });
      if (!roadmap) throw new NotFoundError("Roadmap");
      if (roadmap.status !== "proposed") throw new ConflictError("Only a proposed roadmap can be withdrawn");
      await cancelApprovalRequests(tx, "roadmap", roadmapId);
      await tx.roadmap.update({ where: { id: roadmapId }, data: { status: "draft" } });
    },
    { reason: "Roadmap withdrawn from approval" },
  );
}

/**
 * Records an approver's decision on a roadmap request and applies the outcome in the same
 * transaction: approval makes the roadmap the goal's approved plan and supersedes the previous
 * one; rejection returns it to draft for the consultant.
 */
export async function decideRoadmap(ctx: RequestContext, requestId: string, input: DecisionInput): Promise<DecisionOutcome> {
  requirePermission(ctx, "roadmap:read");
  return withContext(
    ctx,
    async (tx) => {
      const request = await tx.approvalRequest.findUnique({ where: { id: requestId }, select: { subjectType: true, subjectId: true } });
      if (!request || request.subjectType !== "roadmap") throw new NotFoundError("Approval request");
      const roadmap = await tx.roadmap.findUnique({ where: { id: request.subjectId } });
      if (!roadmap) throw new NotFoundError("Roadmap");
      if (roadmap.status !== "proposed") throw new ConflictError("This roadmap is not awaiting approval");

      const outcome = await recordDecision(tx, ctx, requestId, input);
      if (outcome.status === "approved") {
        await tx.roadmap.updateMany({
          where: { goalId: roadmap.goalId, id: { not: roadmap.id }, status: { in: ["approved", "active"] } },
          data: { status: "superseded" },
        });
        await tx.roadmap.update({ where: { id: roadmap.id }, data: { status: "approved", approvedAt: new Date() } });
      } else if (outcome.status === "rejected") {
        await tx.roadmap.update({ where: { id: roadmap.id }, data: { status: "draft" } });
      }
      return outcome;
    },
    { reason: "Roadmap approval decision" },
  );
}
