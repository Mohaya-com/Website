import {
  assessmentQuestions,
  levelSuggestion,
  type AnswerBrief,
  type ControlBrief,
  type CriterionBrief,
} from "@murshid/ai/prompts";
import { Prisma, type Tx } from "@murshid/db";
import { newId, pickText, type LocalizedText, type ResourceScope } from "@murshid/shared";
import { z } from "zod";
import { recordAiDecision, runStructured } from "../ai";
import { hasPermission, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { retrieve, SUPPORTING_SOURCE_CODE, toSourceDocuments, type RetrievedChunk } from "../knowledge";
import { enforceSod } from "../sod";
import { writeSnapshots } from "./snapshots";

/**
 * Assessment wizard (PLAN 2.5): AI diagnostic questions per control, saved answers, an AI level
 * suggestion with rationale and gaps, and confirmation by a named assessor under segregation of
 * duties. Only confirmation changes the control's live status.
 */

const LocalizedSchema = z.object({ ar: z.string().trim().max(300), en: z.string().trim().max(300) });

export const CreateAssessmentSchema = z.object({
  frameworkId: z.uuid(),
  title: LocalizedSchema.refine((t) => t.ar || t.en, "A title is required"),
  domainCodes: z.array(z.string()).default([]),
  periodStart: z.iso.date().nullable().default(null),
  periodEnd: z.iso.date().nullable().default(null),
  leadAssessorId: z.uuid().nullable().default(null),
});
export type CreateAssessmentInput = z.input<typeof CreateAssessmentSchema>;

function scopeOf(control: { frameworkId: string; domainId: string }): ResourceScope {
  return { frameworkId: control.frameworkId, domainId: control.domainId };
}

export async function createAssessment(ctx: RequestContext, raw: CreateAssessmentInput): Promise<string> {
  const input = CreateAssessmentSchema.parse(raw);
  requirePermission(ctx, "assessment:manage", { frameworkId: input.frameworkId });
  return withContext(ctx, async (tx) => {
    const framework = await tx.framework.findUnique({
      where: { id: input.frameworkId },
      include: { domains: true, controls: { orderBy: { sortOrder: "asc" } } },
    });
    if (!framework) throw new NotFoundError("Framework");
    const domainIds = new Set(
      framework.domains.filter((d) => !input.domainCodes.length || input.domainCodes.includes(d.code)).map((d) => d.id),
    );
    const controls = framework.controls.filter((c) => domainIds.has(c.domainId));
    if (!controls.length) throw new ValidationError("No controls in the chosen scope.");
    const statuses = await tx.controlStatus.findMany({ where: { controlId: { in: controls.map((c) => c.id) } } });
    const targetOf = new Map(statuses.map((s) => [s.controlId, s.targetLevel]));
    const id = newId();
    await tx.assessment.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        frameworkId: framework.id,
        title: input.title,
        domainCodes: input.domainCodes,
        periodStart: input.periodStart ? new Date(input.periodStart) : null,
        periodEnd: input.periodEnd ? new Date(input.periodEnd) : null,
        leadAssessorId: input.leadAssessorId ?? ctx.membershipId,
        status: "in_progress",
        createdById: ctx.membershipId,
      },
    });
    await tx.controlAssessment.createMany({
      data: controls.map((c) => ({
        id: newId(),
        tenantId: ctx.tenantId,
        assessmentId: id,
        controlId: c.id,
        targetLevel: targetOf.get(c.id) ?? ctx.settings.maturity.defaultTarget,
      })),
    });
    return id;
  });
}

export interface AssessmentSummary {
  id: string;
  frameworkId: string;
  frameworkCode: string;
  title: LocalizedText;
  status: "draft" | "in_progress" | "in_review" | "completed";
  controls: number;
  suggested: number;
  confirmed: number;
  createdAt: Date;
  completedAt: Date | null;
}

export async function listAssessments(ctx: RequestContext): Promise<AssessmentSummary[]> {
  requirePermission(ctx, "assessment:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.assessment.findMany({
      orderBy: { createdAt: "desc" },
      include: { framework: { select: { code: true } }, controls: { select: { status: true } } },
    });
    return rows.map((a) => ({
      id: a.id,
      frameworkId: a.frameworkId,
      frameworkCode: a.framework.code,
      title: a.title as LocalizedText,
      status: a.status,
      controls: a.controls.length,
      suggested: a.controls.filter((c) => c.status === "suggested").length,
      confirmed: a.controls.filter((c) => c.status === "confirmed").length,
      createdAt: a.createdAt,
      completedAt: a.completedAt,
    }));
  });
}

export interface ControlAssessmentRow {
  id: string;
  controlId: string;
  code: string;
  title: LocalizedText;
  domainCode: string;
  domainTitle: LocalizedText;
  status: "open" | "suggested" | "confirmed";
  answered: number;
  questions: number;
  aiSuggestedLevel: number | null;
  currentLevel: number | null;
  targetLevel: number | null;
}

export async function getAssessment(
  ctx: RequestContext,
  assessmentId: string,
): Promise<{ summary: AssessmentSummary; periodStart: Date | null; periodEnd: Date | null; controls: ControlAssessmentRow[] }> {
  requirePermission(ctx, "assessment:read");
  return withContext(ctx, async (tx) => {
    const a = await tx.assessment.findUnique({
      where: { id: assessmentId },
      include: {
        framework: { select: { code: true } },
        controls: { include: { control: { include: { domain: true } } } },
        answers: { select: { controlId: true, answer: true } },
      },
    });
    if (!a) throw new NotFoundError("Assessment");
    const rows = a.controls
      .map((ca) => {
        const answers = a.answers.filter((x) => x.controlId === ca.controlId);
        return {
          id: ca.id,
          controlId: ca.controlId,
          code: ca.control.code,
          title: ca.control.title as LocalizedText,
          domainCode: ca.control.domain.code,
          domainTitle: ca.control.domain.title as LocalizedText,
          status: ca.status,
          answered: answers.filter((x) => x.answer !== "").length,
          questions: answers.length,
          aiSuggestedLevel: ca.aiSuggestedLevel,
          currentLevel: ca.currentLevel,
          targetLevel: ca.targetLevel,
          sort: [ca.control.domain.sortOrder, ca.control.sortOrder],
        };
      })
      .sort((x, y) => x.sort[0]! - y.sort[0]! || x.sort[1]! - y.sort[1]!)
      .map(({ sort: _sort, ...r }) => r);
    return {
      summary: {
        id: a.id,
        frameworkId: a.frameworkId,
        frameworkCode: a.framework.code,
        title: a.title as LocalizedText,
        status: a.status,
        controls: rows.length,
        suggested: rows.filter((r) => r.status === "suggested").length,
        confirmed: rows.filter((r) => r.status === "confirmed").length,
        createdAt: a.createdAt,
        completedAt: a.completedAt,
      },
      periodStart: a.periodStart,
      periodEnd: a.periodEnd,
      controls: rows,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// One control

export interface QuestionView {
  key: string;
  text: LocalizedText;
  level: number;
  criterionCode: string | null;
  answerType: "yes_no" | "yes_partial_no" | "text";
  evidenceHint: LocalizedText | null;
  answer: string;
  note: string | null;
}

export interface ControlAssessmentDetail {
  id: string;
  assessmentId: string;
  assessmentStatus: string;
  frameworkCode: string;
  frameworkName: LocalizedText;
  control: { id: string; code: string; title: LocalizedText; domainCode: string; domainTitle: LocalizedText };
  status: "open" | "suggested" | "confirmed";
  levels: Array<{ level: number; name: LocalizedText }>;
  criteria: Array<{ id: string; code: string; level: number; text: LocalizedText; textStatus: string; result: "met" | "partial" | "not_met" | null; note: string | null; aiResult: "met" | "partial" | "not_met" | null }>;
  questions: QuestionView[];
  ai: {
    level: number | null;
    rationale: LocalizedText | null;
    gaps: LocalizedText[];
    sources: Array<{ chunkId: string; title: string; sectionPath: string }>;
    confidence: string | null;
  };
  currentLevel: number | null;
  targetLevel: number | null;
  rationale: string | null;
  gaps: string[];
  confirmedBy: string | null;
  confirmedAt: Date | null;
  ownerId: string | null;
  ownerName: string | null;
  uploads: Array<{ id: string; title: string; status: string; chunkCount: number }>;
  canManage: boolean;
  canConfirm: boolean;
  /** The viewer owns the control, so confirming needs an override (or a relaxed rule). */
  sodConflict: boolean;
}

async function loadControlAssessment(tx: Tx, id: string) {
  const ca = await tx.controlAssessment.findUnique({
    where: { id },
    include: {
      assessment: { include: { framework: { include: { maturityModel: { include: { levels: true, criteria: true } } } } } },
      control: { include: { domain: true } },
      criteria: true,
    },
  });
  if (!ca) throw new NotFoundError("Control assessment");
  const model = ca.assessment.framework.maturityModel;
  const levels = (model?.levels ?? []).sort((a, b) => a.level - b.level);
  const levelOf = new Map(levels.map((l) => [l.id, l.level]));
  const criteria = (model?.criteria ?? [])
    .filter((c) => c.controlId == null || c.controlId === ca.controlId)
    .sort((a, b) => (levelOf.get(a.levelId) ?? 0) - (levelOf.get(b.levelId) ?? 0) || a.sortOrder - b.sortOrder)
    .map((c) => ({ ...c, level: levelOf.get(c.levelId) ?? 0 }));
  const status = await tx.controlStatus.findUnique({
    where: { tenantId_controlId: { tenantId: ca.tenantId, controlId: ca.controlId } },
  });
  return { ca, levels, criteria, status };
}

function controlKey(frameworkCode: string, code: string) {
  return `${frameworkCode}:${code}`;
}

export async function getControlAssessment(ctx: RequestContext, id: string): Promise<ControlAssessmentDetail> {
  requirePermission(ctx, "assessment:read");
  return withContext(ctx, async (tx) => {
    const { ca, levels, criteria, status } = await loadControlAssessment(tx, id);
    const answers = await tx.assessmentAnswer.findMany({
      where: { assessmentId: ca.assessmentId, controlId: ca.controlId },
      orderBy: [{ level: "asc" }, { sortOrder: "asc" }],
    });
    const aiCriteria = new Map(
      ((ca.aiGaps as { criteria?: Array<{ code: string; result: string }> } | null)?.criteria ?? []).map((c) => [c.code, c.result]),
    );
    const sourceChunks = ca.aiSourceChunkIds.length
      ? await tx.knowledgeChunk.findMany({
          where: { id: { in: ca.aiSourceChunkIds } },
          select: { id: true, sectionPath: true, document: { select: { title: true } } },
        })
      : [];
    const key = controlKey(ca.assessment.framework.code, ca.control.code);
    const uploads = await tx.sourceDocument.findMany({
      where: { source: { code: SUPPORTING_SOURCE_CODE, tenantId: ctx.tenantId }, chunks: { some: { controlKeys: { has: key } } } },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, status: true, chunkCount: true },
    });
    const names = await membershipNames(tx, [ca.confirmedById, status?.ownerId]);
    const scope = scopeOf(ca.control);
    const aiGaps = ca.aiGaps as { gaps?: LocalizedText[]; confidence?: string } | null;
    return {
      id: ca.id,
      assessmentId: ca.assessmentId,
      assessmentStatus: ca.assessment.status,
      frameworkCode: ca.assessment.framework.code,
      frameworkName: ca.assessment.framework.name as LocalizedText,
      control: {
        id: ca.control.id,
        code: ca.control.code,
        title: ca.control.title as LocalizedText,
        domainCode: ca.control.domain.code,
        domainTitle: ca.control.domain.title as LocalizedText,
      },
      status: ca.status,
      levels: levels.map((l) => ({ level: l.level, name: l.name as LocalizedText })),
      criteria: criteria.map((c) => {
        const r = ca.criteria.find((x) => x.criterionId === c.id);
        return {
          id: c.id,
          code: c.code,
          level: c.level,
          text: c.text as LocalizedText,
          textStatus: c.textStatus,
          result: r?.result ?? null,
          note: r?.note ?? null,
          aiResult: (aiCriteria.get(c.code) as "met" | "partial" | "not_met" | undefined) ?? null,
        };
      }),
      questions: answers.map((a) => ({
        key: a.questionKey,
        text: a.question as LocalizedText,
        level: a.level,
        criterionCode: a.criterionCode,
        answerType: a.answerType as QuestionView["answerType"],
        evidenceHint: (a.evidenceHint as LocalizedText | null) ?? null,
        answer: a.answer,
        note: a.note,
      })),
      ai: {
        level: ca.aiSuggestedLevel,
        rationale: (ca.aiRationale as LocalizedText | null) ?? null,
        gaps: aiGaps?.gaps ?? [],
        confidence: aiGaps?.confidence ?? null,
        sources: sourceChunks.map((c) => ({ chunkId: c.id, title: c.document.title, sectionPath: c.sectionPath })),
      },
      currentLevel: ca.currentLevel,
      targetLevel: ca.targetLevel,
      rationale: ca.rationale,
      gaps: ca.gaps,
      confirmedBy: ca.confirmedById ? (names.get(ca.confirmedById) ?? null) : null,
      confirmedAt: ca.confirmedAt,
      ownerId: status?.ownerId ?? null,
      ownerName: status?.ownerId ? (names.get(status.ownerId) ?? null) : null,
      uploads,
      canManage: hasPermission(ctx, "assessment:manage", scope) && ca.assessment.status !== "completed",
      canConfirm: hasPermission(ctx, "assessment:confirm", scope) && ca.assessment.status !== "completed",
      sodConflict: !!status?.ownerId && status.ownerId === ctx.membershipId,
    };
  });
}

/** The model works from the English text; it writes its output in both languages. */
function briefs(
  ca: Awaited<ReturnType<typeof loadControlAssessment>>["ca"],
  criteria: Awaited<ReturnType<typeof loadControlAssessment>>["criteria"],
): { control: ControlBrief; criteria: CriterionBrief[] } {
  return {
    control: {
      frameworkCode: ca.assessment.framework.code,
      frameworkName: pickText(ca.assessment.framework.name, "en"),
      code: ca.control.code,
      title: pickText(ca.control.title, "en"),
      domain: `${ca.control.domain.code} ${pickText(ca.control.domain.title, "en")}`.trim(),
    },
    criteria: criteria.map((c) => {
      const text = c.text as LocalizedText;
      return { code: c.code, level: c.level, text: text.en || text.ar, ...(text.ar ? { textAr: text.ar } : {}) };
    }),
  };
}

async function controlChunks(tx: Tx, frameworkCode: string, code: string, title: string): Promise<RetrievedChunk[]> {
  const key = controlKey(frameworkCode, code);
  return retrieve(tx, {
    text: `${code} ${title}`.trim(),
    requireControlKeys: [key],
    boostControlKeys: [key],
    limit: 8,
  });
}

function editable(ca: { assessment: { status: string } }) {
  if (ca.assessment.status === "completed") throw new ConflictError("The assessment is completed.");
}

/** Generates diagnostic questions for one control. Answered questions are kept; unanswered ones are replaced. */
export async function generateQuestions(ctx: RequestContext, controlAssessmentId: string): Promise<number> {
  const { ca, levels, criteria, chunks } = await withContext(ctx, async (tx) => {
    const loaded = await loadControlAssessment(tx, controlAssessmentId);
    requirePermission(ctx, "assessment:manage", scopeOf(loaded.ca.control));
    editable(loaded.ca);
    const chunks = await controlChunks(tx, loaded.ca.assessment.framework.code, loaded.ca.control.code, pickText(loaded.ca.control.title, "en"));
    return { ...loaded, chunks };
  });
  const b = briefs(ca, criteria);
  const run = await runStructured(
    ctx,
    assessmentQuestions,
    { control: b.control, criteria: b.criteria, levels: levels.map((l) => l.level), documents: toSourceDocuments(chunks) },
    (o) => {
      const problems: string[] = [];
      const keys = o.questions.map((q) => q.key);
      if (new Set(keys).size !== keys.length) problems.push("Question keys repeat.");
      const known = new Set(criteria.map((c) => c.code));
      const unknown = o.questions.map((q) => q.criterionCode).filter((c): c is string => !!c && !known.has(c));
      if (unknown.length) problems.push(`Unknown criteria: ${unknown.join(", ")}`);
      return problems;
    },
  );
  return withContext(ctx, async (tx) => {
    const answered = await tx.assessmentAnswer.findMany({
      where: { assessmentId: ca.assessmentId, controlId: ca.controlId, answer: { not: "" } },
      select: { questionKey: true },
    });
    const keep = new Set(answered.map((a) => a.questionKey));
    await tx.assessmentAnswer.deleteMany({ where: { assessmentId: ca.assessmentId, controlId: ca.controlId, answer: "" } });
    const fresh = run.data.questions.filter((q) => !keep.has(q.key));
    await tx.assessmentAnswer.createMany({
      data: fresh.map((q, i) => ({
        id: newId(),
        tenantId: ctx.tenantId,
        assessmentId: ca.assessmentId,
        controlId: ca.controlId,
        questionKey: q.key,
        question: q.text,
        level: q.level,
        criterionCode: q.criterionCode,
        answerType: q.answerType,
        evidenceHint: q.evidenceHint,
        sortOrder: i,
        aiInteractionId: run.interactionId,
      })),
    });
    return fresh.length;
  });
}

export const AnswersSchema = z.array(
  z.object({
    key: z.string().min(1).max(80),
    answer: z.string().trim().max(4000),
    note: z.string().trim().max(2000).nullable().default(null),
  }),
);

export async function saveAnswers(
  ctx: RequestContext,
  controlAssessmentId: string,
  raw: z.input<typeof AnswersSchema>,
): Promise<void> {
  const answers = AnswersSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const { ca } = await loadControlAssessment(tx, controlAssessmentId);
    requirePermission(ctx, "assessment:manage", scopeOf(ca.control));
    editable(ca);
    for (const a of answers) {
      const row = await tx.assessmentAnswer.findUnique({
        where: { assessmentId_controlId_questionKey: { assessmentId: ca.assessmentId, controlId: ca.controlId, questionKey: a.key } },
      });
      if (!row) throw new ValidationError(`Unknown question ${a.key}`);
      if (row.answerType !== "text" && a.answer && !["yes", "partial", "no", "unknown"].includes(a.answer))
        throw new ValidationError(`Answer for ${a.key} must be yes, partial, no or unknown.`);
      if (row.answerType === "yes_no" && a.answer === "partial")
        throw new ValidationError(`${a.key} is a yes/no question.`);
      await tx.assessmentAnswer.update({
        where: { id: row.id },
        data: { answer: a.answer, note: a.note || null, answeredById: ctx.membershipId },
      });
    }
  });
}

/** Asks the AI for a level suggestion from the answers and the control's documents. */
export async function suggestLevel(ctx: RequestContext, controlAssessmentId: string): Promise<number> {
  const { ca, levels, criteria, chunks, answers } = await withContext(ctx, async (tx) => {
    const loaded = await loadControlAssessment(tx, controlAssessmentId);
    requirePermission(ctx, "assessment:manage", scopeOf(loaded.ca.control));
    editable(loaded.ca);
    if (loaded.ca.status === "confirmed") throw new ConflictError("This control is already confirmed.");
    const answers = await tx.assessmentAnswer.findMany({
      where: { assessmentId: loaded.ca.assessmentId, controlId: loaded.ca.controlId },
      orderBy: [{ level: "asc" }, { sortOrder: "asc" }],
    });
    if (!answers.some((a) => a.answer !== "")) throw new ValidationError("Answer at least one question first.");
    const chunks = await controlChunks(tx, loaded.ca.assessment.framework.code, loaded.ca.control.code, pickText(loaded.ca.control.title, "en"));
    return { ...loaded, chunks, answers };
  });
  const b = briefs(ca, criteria);
  const levelNumbers = levels.map((l) => l.level);
  const answerBriefs: AnswerBrief[] = answers.map((a) => ({
    question: pickText(a.question, "en"),
    level: a.level,
    criterionCode: a.criterionCode,
    answer: a.answer || "unknown",
    note: a.note,
  }));
  const run = await runStructured(
    ctx,
    levelSuggestion,
    {
      control: b.control,
      levels: levelNumbers,
      criteria: b.criteria,
      answers: answerBriefs,
      targetLevel: ca.targetLevel,
      documents: toSourceDocuments(chunks),
    },
    (o) => {
      const problems: string[] = [];
      if (levelNumbers.length && !levelNumbers.includes(o.suggestedLevel)) problems.push(`Level ${o.suggestedLevel} is not in the model.`);
      const known = new Set(criteria.map((c) => c.code));
      const unknown = o.criteria.map((c) => c.code).filter((c) => !known.has(c));
      if (unknown.length) problems.push(`Unknown criteria: ${unknown.join(", ")}`);
      return problems;
    },
  );
  await withContext(ctx, (tx) =>
    tx.controlAssessment.update({
      where: { id: ca.id },
      data: {
        status: "suggested",
        aiSuggestedLevel: run.data.suggestedLevel,
        aiRationale: run.data.rationale,
        aiGaps: {
          gaps: run.data.gaps.map((g) => g.text),
          criteria: run.data.criteria.map((c) => ({ code: c.code, result: c.result, note: c.note })),
          confidence: run.data.confidence,
        } as Prisma.InputJsonValue,
        aiSourceChunkIds: run.data.sourceChunkIds,
        aiInteractionId: run.interactionId,
      },
    }),
  );
  return run.data.suggestedLevel;
}

export const ConfirmSchema = z.object({
  level: z.number().int().min(0).max(5),
  targetLevel: z.number().int().min(1).max(5).nullable().default(null),
  rationale: z.string().trim().min(10, "Explain the level in a sentence or two").max(4000),
  gaps: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  criteria: z
    .array(z.object({ criterionId: z.uuid(), result: z.enum(["met", "partial", "not_met"]), note: z.string().trim().max(1000).nullable().default(null) }))
    .default([]),
  /** Needed when the assessor owns the control (rule assessor_control_owner) and holds sod:override. */
  overrideReason: z.string().trim().max(1000).nullable().default(null),
});
export type ConfirmInput = z.input<typeof ConfirmSchema>;

/**
 * The assessor confirms (or changes) the level. This is the only step that sets the assessed
 * level; it updates the control's live status and writes maturity snapshots.
 */
export async function confirmLevel(ctx: RequestContext, controlAssessmentId: string, raw: ConfirmInput): Promise<void> {
  const input = ConfirmSchema.parse(raw);
  await withContext(
    ctx,
    async (tx) => {
      const { ca, levels, criteria, status } = await loadControlAssessment(tx, controlAssessmentId);
      requirePermission(ctx, "assessment:confirm", scopeOf(ca.control));
      editable(ca);
      if (levels.length && !levels.some((l) => l.level === input.level)) throw new ValidationError(`Level ${input.level} is not in the model.`);
      const knownCriteria = new Set(criteria.map((c) => c.id));
      if (input.criteria.some((c) => !knownCriteria.has(c.criterionId))) throw new ValidationError("Unknown criterion.");
      await enforceSod(tx, ctx, {
        rule: "assessor_control_owner",
        conflictingIds: [status?.ownerId],
        entityType: "control_assessment",
        entityId: ca.id,
        overrideReason: input.overrideReason,
      });
      const now = new Date();
      const target = input.targetLevel ?? ca.targetLevel ?? ctx.settings.maturity.defaultTarget;
      await tx.controlAssessment.update({
        where: { id: ca.id },
        data: {
          status: "confirmed",
          currentLevel: input.level,
          targetLevel: target,
          rationale: input.rationale,
          gaps: input.gaps,
          assessorId: ctx.membershipId,
          confirmedById: ctx.membershipId,
          confirmedAt: now,
        },
      });
      for (const c of input.criteria) {
        await tx.criterionResult.upsert({
          where: { controlAssessmentId_criterionId: { controlAssessmentId: ca.id, criterionId: c.criterionId } },
          create: { id: newId(), tenantId: ctx.tenantId, controlAssessmentId: ca.id, criterionId: c.criterionId, result: c.result, note: c.note, recordedById: ctx.membershipId },
          update: { result: c.result, note: c.note, recordedById: ctx.membershipId },
        });
      }
      if (ca.aiInteractionId)
        await recordAiDecision(tx, ctx, ca.aiInteractionId, ca.aiSuggestedLevel === input.level ? "accepted" : "modified");
      await tx.controlStatus.upsert({
        where: { tenantId_controlId: { tenantId: ctx.tenantId, controlId: ca.controlId } },
        create: {
          id: newId(),
          tenantId: ctx.tenantId,
          controlId: ca.controlId,
          frameworkId: ca.control.frameworkId,
          assessedLevel: input.level,
          targetLevel: target,
          lastAssessmentId: ca.assessmentId,
          changedAt: now,
          changedById: ctx.membershipId,
        },
        update: {
          assessedLevel: input.level,
          targetLevel: target,
          lastAssessmentId: ca.assessmentId,
          changedAt: now,
          changedById: ctx.membershipId,
        },
      });
      await writeSnapshots(tx, ctx, ca.control.frameworkId, "assessment", { controlIds: [ca.controlId] });
      const open = await tx.controlAssessment.count({ where: { assessmentId: ca.assessmentId, status: { not: "confirmed" } } });
      if (open === 0)
        await tx.assessment.update({ where: { id: ca.assessmentId }, data: { status: "completed", completedAt: now } });
    },
    { reason: "Maturity level confirmed" },
  );
}

/** Rejects the AI suggestion without confirming a level; the assessor can answer more and ask again. */
export async function dismissSuggestion(ctx: RequestContext, controlAssessmentId: string): Promise<void> {
  await withContext(ctx, async (tx) => {
    const { ca } = await loadControlAssessment(tx, controlAssessmentId);
    requirePermission(ctx, "assessment:manage", scopeOf(ca.control));
    if (ca.status !== "suggested") return;
    if (ca.aiInteractionId) await recordAiDecision(tx, ctx, ca.aiInteractionId, "rejected");
    await tx.controlAssessment.update({
      where: { id: ca.id },
      data: { status: "open", aiSuggestedLevel: null, aiRationale: Prisma.DbNull, aiGaps: Prisma.DbNull, aiSourceChunkIds: [], aiInteractionId: null },
    });
  });
}

export const OwnerSchema = z.object({
  ownerId: z.uuid().nullable(),
  departmentId: z.uuid().nullable().default(null),
  targetLevel: z.number().int().min(1).max(5).nullable().default(null),
});

/** Sets a control's owner, owning department and target in its live status. */
export async function setControlOwnership(ctx: RequestContext, controlId: string, raw: z.input<typeof OwnerSchema>): Promise<void> {
  const input = OwnerSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const control = await tx.control.findUnique({ where: { id: controlId } });
    if (!control) throw new NotFoundError("Control");
    requirePermission(ctx, "assessment:manage", scopeOf(control));
    if (input.ownerId && !(await tx.tenantMembership.findUnique({ where: { id: input.ownerId } })))
      throw new ValidationError("Unknown owner.");
    await tx.controlStatus.upsert({
      where: { tenantId_controlId: { tenantId: ctx.tenantId, controlId } },
      create: {
        id: newId(),
        tenantId: ctx.tenantId,
        controlId,
        frameworkId: control.frameworkId,
        ownerId: input.ownerId,
        departmentId: input.departmentId,
        targetLevel: input.targetLevel,
      },
      update: {
        ownerId: input.ownerId,
        departmentId: input.departmentId,
        ...(input.targetLevel != null ? { targetLevel: input.targetLevel } : {}),
      },
    });
  });
}

/** Active members who can be named control owners or lead assessors. */
export async function assignableMembers(ctx: RequestContext): Promise<Array<{ id: string; name: string }>> {
  requirePermission(ctx, "assessment:manage");
  return withContext(ctx, async (tx) => {
    const rows = await tx.tenantMembership.findMany({
      where: { status: "active" },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
    });
    return rows.map((r) => ({ id: r.id, name: r.user.name }));
  });
}
