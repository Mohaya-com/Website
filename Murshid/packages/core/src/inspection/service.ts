import type { Tx } from "@murshid/db";
import { inspectionFindings, inspectionPlan, type InspectionControlBrief } from "@murshid/ai/prompts";
import { evidenceRef, lt, newId, pickText, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { runStructured } from "../ai";
import { createApprovalRequest, latestRequestFor, recordDecision, type ApprovalRequestView, type DecisionInput, type DecisionOutcome } from "../approvals";
import { liveControls } from "../assessment";
import { hasPermission, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { retrieve, toSourceDocuments } from "../knowledge";
import { insertTask, nextNumbers } from "../tasks";
import { sampleControls, scoreRubric, type EvidenceFact, type Rating, type ScoreReason, type Severity } from "./rubric";

/**
 * Mock SAMA inspection (PLAN 5.5). The AI plays the inspector: it samples the controls most at
 * risk, requests evidence and asks probing questions. People answer and attach evidence; the
 * fixed rubric scores the answers and finds the gaps; the AI writes the findings. Gaps become
 * tasks only after leadership approves (approval subject "inspection").
 */

export function inspectionRef(number: number): string {
  return `INS-${String(number).padStart(4, "0")}`;
}

export const REASON_TEXT: Record<ScoreReason, LocalizedText> = {
  evidence_valid: lt("دليل معتمد وساري.", "Approved, current evidence."),
  evidence_expiring: lt("الدليل المعتمد ينتهي خلال 30 يوماً.", "The approved evidence expires within 30 days."),
  evidence_in_review: lt("الدليل ما زال قيد المراجعة.", "The evidence is still in review."),
  answer_only: lt("إجابة مكتوبة دون دليل.", "A written answer without evidence."),
  nothing: lt("لم يُقدَّم دليل ولا إجابة.", "No evidence or answer was given."),
  answer_with_evidence: lt("إجابة وافية مدعومة بدليل.", "A full answer backed by evidence."),
  answer_without_evidence: lt("إجابة وافية دون دليل مرفق.", "A full answer without attached evidence."),
  thin_answer: lt("إجابة مقتضبة لا تكفي لإقناع المفتش.", "A brief answer that would not satisfy an inspector."),
  no_answer: lt("لم تُقدَّم إجابة.", "No answer was given."),
};

export const RATING_LABELS: Record<Rating, LocalizedText> = {
  ready: lt("جاهز", "Ready"),
  partially_ready: lt("جاهز جزئياً", "Partially ready"),
  not_ready: lt("غير جاهز", "Not ready"),
};

const canRead = (ctx: RequestContext) => hasPermission(ctx, "report:read") || hasPermission(ctx, "inspection:run");

function requireRead(ctx: RequestContext) {
  if (!canRead(ctx)) requirePermission(ctx, "report:read");
}

export const StartInspectionSchema = z.object({
  frameworkId: z.uuid(),
  domainId: z.uuid().nullish(),
});

export interface InspectionScopeOption {
  id: string;
  code: string;
  name: LocalizedText;
  domains: Array<{ id: string; code: string; title: LocalizedText }>;
}

/** The frameworks (with their domains) an inspection can cover. */
export async function inspectionOptions(ctx: RequestContext): Promise<InspectionScopeOption[]> {
  requirePermission(ctx, "inspection:run");
  return withContext(ctx, async (tx) => {
    const frameworks = await tx.framework.findMany({
      where: { isStub: false },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, domains: { orderBy: { sortOrder: "asc" }, select: { id: true, code: true, title: true } } },
    });
    return frameworks.map((f) => ({
      id: f.id,
      code: f.code,
      name: f.name as LocalizedText,
      domains: f.domains.map((d) => ({ id: d.id, code: d.code, title: d.title as LocalizedText })),
    }));
  });
}

/** Starts an inspection: samples controls, asks the AI inspector for its requests. */
export async function startInspection(ctx: RequestContext, raw: z.input<typeof StartInspectionSchema>): Promise<string> {
  requirePermission(ctx, "inspection:run");
  const input = StartInspectionSchema.parse(raw);
  const prep = await withContext(ctx, async (tx) => {
    const framework = await tx.framework.findUnique({ where: { id: input.frameworkId }, include: { maturityModel: { include: { criteria: true, levels: true } } } });
    if (!framework) throw new NotFoundError("Framework");
    const domain = input.domainId ? await tx.frameworkDomain.findFirst({ where: { id: input.domainId, frameworkId: framework.id } }) : null;
    if (input.domainId && !domain) throw new NotFoundError("Domain");
    const live = (await liveControls(tx, ctx.settings, framework.id)).filter((c) => !domain || c.domainId === domain.id);
    if (!live.length) throw new ValidationError("There are no controls to inspect in this scope");
    const sample = sampleControls(live);
    const ids = sample.map((c) => c.controlId);
    const [controls, links, openTasks] = await Promise.all([
      tx.control.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, title: true } }),
      tx.evidenceControl.findMany({
        where: { controlId: { in: ids }, evidence: { status: "approved" } },
        select: { controlId: true, criterionId: true, evidence: { select: { validUntil: true } } },
      }),
      tx.task.groupBy({ by: ["controlId"], where: { controlId: { in: ids }, status: { notIn: ["done", "cancelled"] } }, _count: true }),
    ]);
    const levels = new Map((framework.maturityModel?.levels ?? []).map((l) => [l.id, l.level]));
    const criteria = (framework.maturityModel?.criteria ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
    const now = new Date();
    const chunks = await retrieve(tx, {
      text: `inspection evidence ${domain ? pickText(domain.title as LocalizedText, "en") : ""}`,
      frameworkCodes: [framework.code],
      limit: 4,
    });
    return { framework, domain, sample, controls, links, openTasks, levels, criteria, now, chunks };
  });
  const byId = new Map(prep.controls.map((c) => [c.id, c]));
  const briefs: Array<InspectionControlBrief & { controlId: string }> = prep.sample.map((c) => {
    const control = byId.get(c.controlId)!;
    const applicable = prep.criteria.filter((k) => k.controlId == null || k.controlId === c.controlId);
    return {
      controlId: c.controlId,
      code: control.code,
      title: pickText(control.title as LocalizedText, "en"),
      level: c.level,
      target: c.target,
      criteria: applicable.map((k) => ({
        key: k.code,
        text: pickText(k.text as LocalizedText, "en"),
        met: prep.links.some((l) => l.controlId === c.controlId && l.criterionId === k.id && (!l.evidence.validUntil || l.evidence.validUntil >= prep.now)),
      })),
      openTasks: prep.openTasks.find((t) => t.controlId === c.controlId)?._count ?? 0,
    };
  });
  const codes = new Set(briefs.map((b) => b.code));
  const scope = prep.domain
    ? `${prep.framework.code} ${prep.domain.code} ${pickText(prep.domain.title as LocalizedText, "en")}`.trim()
    : `${prep.framework.code}`;
  const run = await runStructured(
    ctx,
    inspectionPlan,
    { frameworkName: pickText(prep.framework.name as LocalizedText, "en"), scope, controls: briefs, documents: toSourceDocuments(prep.chunks) },
    (plan) => [
      ...plan.items.filter((i) => !codes.has(i.controlCode)).map((i) => `Unknown control ${i.controlCode}`),
      ...plan.items
        .filter((i) => i.kind === "evidence_request" && i.criterionKey && !briefs.find((b) => b.code === i.controlCode)?.criteria.some((k) => k.key === i.criterionKey))
        .map((i) => `Unknown criterion ${i.criterionKey} for ${i.controlCode}`),
    ],
  );
  return withContext(ctx, async (tx) => {
    const number = await nextNumbers(tx, ctx.tenantId, "inspection");
    const id = newId();
    await tx.inspection.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number,
        frameworkId: prep.framework.id,
        domainId: prep.domain?.id ?? null,
        summary: run.data.opening,
        aiInteractionId: run.interactionId,
        startedById: ctx.membershipId,
      },
    });
    const byCode = new Map(briefs.map((b) => [b.code, b.controlId]));
    await tx.inspectionItem.createMany({
      data: run.data.items.map((item, i) => ({
        id: newId(),
        tenantId: ctx.tenantId,
        inspectionId: id,
        controlId: byCode.get(item.controlCode)!,
        kind: item.kind,
        sortOrder: i,
        prompt: item.prompt,
        criterionKey: item.kind === "evidence_request" ? item.criterionKey : null,
      })),
    });
    return id;
  });
}

async function loadOpen(tx: Tx, id: string) {
  const inspection = await tx.inspection.findUnique({ where: { id } });
  if (!inspection) throw new NotFoundError("Inspection");
  if (inspection.status !== "in_progress") throw new ConflictError("This inspection has already been scored");
  return inspection;
}

export const RespondSchema = z.object({
  response: z.string().trim().max(4000).default(""),
  evidenceIds: z.array(z.uuid()).max(10).default([]),
});

export async function respondToItem(ctx: RequestContext, itemId: string, raw: z.input<typeof RespondSchema>): Promise<void> {
  requirePermission(ctx, "inspection:run");
  const input = RespondSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const item = await tx.inspectionItem.findUnique({ where: { id: itemId } });
    if (!item) throw new NotFoundError("Inspection item");
    await loadOpen(tx, item.inspectionId);
    const found = input.evidenceIds.length ? await tx.evidence.count({ where: { id: { in: input.evidenceIds } } }) : 0;
    if (found !== new Set(input.evidenceIds).size) throw new NotFoundError("Evidence");
    await tx.inspectionItem.update({
      where: { id: itemId },
      data: { response: input.response || null, evidenceIds: [...new Set(input.evidenceIds)], respondedById: ctx.membershipId, respondedAt: new Date() },
    });
  });
}

/** Scores the answers with the rubric, records the gaps and asks the AI for the write-up. */
export async function scoreInspection(ctx: RequestContext, id: string, asOf: Date = new Date()): Promise<{ readiness: number; rating: Rating; gaps: number }> {
  requirePermission(ctx, "inspection:run");
  const prep = await withContext(ctx, async (tx) => {
    const inspection = await loadOpen(tx, id);
    const items = await tx.inspectionItem.findMany({ where: { inspectionId: id }, orderBy: { sortOrder: "asc" }, include: { control: { select: { code: true, domainId: true } } } });
    const controlIds = [...new Set(items.map((i) => i.controlId))];
    const attachedIds = [...new Set(items.flatMap((i) => i.evidenceIds))];
    const [attached, onFile, live, domain] = await Promise.all([
      tx.evidence.findMany({ where: { id: { in: attachedIds } }, select: { id: true, status: true, validUntil: true } }),
      tx.evidenceControl.findMany({
        where: { controlId: { in: controlIds }, criterion: { isNot: null } },
        select: { controlId: true, criterion: { select: { code: true } }, evidence: { select: { status: true, validUntil: true } } },
      }),
      liveControls(tx, ctx.settings, inspection.frameworkId),
      inspection.domainId ? tx.frameworkDomain.findUnique({ where: { id: inspection.domainId } }) : null,
    ]);
    return { inspection, items, attached, onFile, live, domain };
  });
  const attachedById = new Map(prep.attached.map((e) => [e.id, e as EvidenceFact]));
  const liveById = new Map(prep.live.map((c) => [c.controlId, c]));
  const controlIds = [...new Set(prep.items.map((i) => i.controlId))];
  const result = scoreRubric(
    controlIds.map((cid) => ({
      controlId: cid,
      level: liveById.get(cid)?.level ?? null,
      target: liveById.get(cid)?.target ?? ctx.settings.maturity.defaultTarget,
      items: prep.items
        .filter((i) => i.controlId === cid)
        .map((i) => ({
          id: i.id,
          kind: i.kind,
          response: i.response,
          attached: i.evidenceIds.map((e) => attachedById.get(e)).filter((e): e is EvidenceFact => !!e),
          onFile:
            i.kind === "evidence_request" && i.criterionKey
              ? prep.onFile.filter((l) => l.controlId === cid && l.criterion?.code === i.criterionKey).map((l) => l.evidence as EvidenceFact)
              : [],
        })),
    })),
    asOf,
  );
  const itemById = new Map(prep.items.map((i) => [i.id, i]));
  const gapInputs = result.gaps.map((g, n) => {
    const item = itemById.get(g.itemId)!;
    return { ref: `G${n + 1}`, controlCode: item.control.code, severity: g.severity, issue: REASON_TEXT[g.reason].en, criterionKey: item.criterionKey };
  });
  const scope = prep.domain ? `${prep.domain.code} ${pickText(prep.domain.title as LocalizedText, "en")}`.trim() : "the framework";
  const findings = await runStructured(ctx, inspectionFindings, { scope, readiness: result.readiness, rating: result.rating, gaps: gapInputs }, (out) => {
    const refs = new Set(gapInputs.map((g) => g.ref));
    return [
      ...out.gaps.filter((g) => !refs.has(g.ref)).map((g) => `Unknown gap ${g.ref}`),
      ...(out.gaps.length !== gapInputs.length ? ["Every gap needs a title and a recommendation"] : []),
    ];
  });
  const written = new Map(findings.data.gaps.map((g) => [g.ref, g]));
  await withContext(ctx, async (tx) => {
    await loadOpen(tx, id);
    for (const s of result.items) {
      await tx.inspectionItem.update({ where: { id: s.id }, data: { score: s.score, finding: REASON_TEXT[s.reason] } });
    }
    await tx.inspectionGap.createMany({
      data: result.gaps.map((g, n) => {
        const w = written.get(`G${n + 1}`)!;
        return {
          id: newId(),
          tenantId: ctx.tenantId,
          inspectionId: id,
          controlId: g.controlId,
          severity: g.severity,
          title: w.title,
          recommendation: w.recommendation,
        };
      }),
    });
    await tx.inspection.update({
      where: { id },
      data: { status: "scored", readiness: result.readiness, rating: result.rating, summary: findings.data.summary, scoredAt: asOf },
    });
  });
  return { readiness: result.readiness, rating: result.rating, gaps: result.gaps.length };
}

export const ProposeGapsSchema = z.object({ gapIds: z.array(z.uuid()).min(1).max(30) });

/** Sends the chosen gaps for approval to become tasks. */
export async function proposeGapTasks(ctx: RequestContext, id: string, raw: z.input<typeof ProposeGapsSchema>): Promise<string> {
  requirePermission(ctx, "inspection:run");
  const input = ProposeGapsSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const inspection = await tx.inspection.findUnique({ where: { id } });
    if (!inspection) throw new NotFoundError("Inspection");
    if (inspection.status !== "scored") throw new ConflictError("Score the inspection before proposing tasks");
    const gaps = await tx.inspectionGap.findMany({ where: { inspectionId: id, id: { in: input.gapIds } } });
    if (gaps.length !== new Set(input.gapIds).size) throw new NotFoundError("Inspection gap");
    if (gaps.some((g) => g.status !== "open")) throw new ConflictError("Only open gaps can be proposed as tasks");
    // A new proposal replaces a pending one: its gaps go back to open.
    await tx.inspectionGap.updateMany({ where: { inspectionId: id, status: "proposed" }, data: { status: "open" } });
    await tx.inspectionGap.updateMany({ where: { id: { in: gaps.map((g) => g.id) } }, data: { status: "proposed" } });
    const request = await createApprovalRequest(tx, ctx, {
      subjectType: "inspection",
      subjectId: id,
      title: lt(
        `تحويل ${gaps.length} من فجوات ${inspectionRef(inspection.number)} إلى مهام`,
        `Turn ${gaps.length} gaps from ${inspectionRef(inspection.number)} into tasks`,
      ),
    });
    await tx.inspection.update({ where: { id }, data: { approvalRequestId: request.id } });
    return request.id;
  });
}

const DUE_DAYS: Record<Severity, number> = { high: 30, medium: 60, low: 90 };
const PRIORITY: Record<Severity, "high" | "medium" | "low"> = { high: "high", medium: "medium", low: "low" };

/** Records the decision; on approval every proposed gap becomes a task in the same transaction. */
export async function decideInspection(ctx: RequestContext, requestId: string, input: DecisionInput, now: Date = new Date()): Promise<DecisionOutcome> {
  return withContext(ctx, async (tx) => {
    const approval = await tx.approvalRequest.findUnique({ where: { id: requestId } });
    if (!approval || approval.subjectType !== "inspection") throw new NotFoundError("Approval request");
    const outcome = await recordDecision(tx, ctx, requestId, input);
    if (!outcome.final) return outcome;
    const gaps = await tx.inspectionGap.findMany({ where: { inspectionId: outcome.subjectId, status: "proposed" }, orderBy: { createdAt: "asc" } });
    if (outcome.status === "rejected") {
      await tx.inspectionGap.updateMany({ where: { id: { in: gaps.map((g) => g.id) } }, data: { status: "open" } });
      return outcome;
    }
    const inspection = await tx.inspection.findUniqueOrThrow({ where: { id: outcome.subjectId } });
    for (const gap of gaps) {
      const due = new Date(now.getTime() + DUE_DAYS[gap.severity as Severity] * 86_400_000).toISOString().slice(0, 10);
      const title = gap.title as LocalizedText;
      const rec = gap.recommendation as LocalizedText;
      const taskId = await insertTask(
        tx,
        ctx,
        {
          title: { ar: title.ar.slice(0, 200), en: title.en.slice(0, 200) },
          description: {
            ar: `${rec.ar}\n\nالمصدر: التفتيش التجريبي ${inspectionRef(inspection.number)}.`,
            en: `${rec.en}\n\nSource: mock inspection ${inspectionRef(inspection.number)}.`,
          },
          controlId: gap.controlId,
          priority: PRIORITY[gap.severity as Severity],
          dueDate: due,
        },
        { authorizedBy: "approval" },
      );
      await tx.inspectionGap.update({ where: { id: gap.id }, data: { status: "accepted", taskId } });
    }
    return outcome;
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface InspectionSummary {
  id: string;
  ref: string;
  frameworkCode: string;
  scope: LocalizedText;
  status: string;
  readiness: number | null;
  rating: Rating | null;
  items: number;
  answered: number;
  gaps: number;
  startedByName: string | null;
  createdAt: Date;
}

function scopeText(framework: { code: string }, domain: { code: string; title: unknown } | null): LocalizedText {
  if (!domain) return lt(`${framework.code}: الإطار كاملاً`, `${framework.code}: whole framework`);
  const title = domain.title as LocalizedText;
  return lt(`${framework.code} ${domain.code} ${title.ar || title.en}`.trim(), `${framework.code} ${domain.code} ${title.en}`.trim());
}

export async function listInspections(ctx: RequestContext): Promise<InspectionSummary[]> {
  requireRead(ctx);
  return withContext(ctx, async (tx) => {
    const rows = await tx.inspection.findMany({
      orderBy: { number: "desc" },
      include: { items: { select: { response: true, evidenceIds: true } }, _count: { select: { gaps: true } } },
    });
    const [frameworks, domains, names] = await Promise.all([
      tx.framework.findMany({ where: { id: { in: rows.map((r) => r.frameworkId) } }, select: { id: true, code: true } }),
      tx.frameworkDomain.findMany({ where: { id: { in: rows.map((r) => r.domainId).filter((x): x is string => !!x) } } }),
      membershipNames(tx, rows.map((r) => r.startedById)),
    ]);
    return rows.map((r) => {
      const fw = frameworks.find((f) => f.id === r.frameworkId) ?? { code: "?" };
      return {
        id: r.id,
        ref: inspectionRef(r.number),
        frameworkCode: fw.code,
        scope: scopeText(fw, domains.find((d) => d.id === r.domainId) ?? null),
        status: r.status,
        readiness: r.readiness,
        rating: (r.rating as Rating | null) ?? null,
        items: r.items.length,
        answered: r.items.filter((i) => i.response || i.evidenceIds.length).length,
        gaps: r._count.gaps,
        startedByName: r.startedById ? (names.get(r.startedById) ?? null) : null,
        createdAt: r.createdAt,
      };
    });
  });
}

export interface InspectionItemView {
  id: string;
  controlId: string;
  controlCode: string;
  kind: "evidence_request" | "question";
  prompt: LocalizedText;
  criterionKey: string | null;
  response: string | null;
  evidence: Array<{ id: string; ref: string; title: string; status: string }>;
  respondedByName: string | null;
  score: number | null;
  finding: LocalizedText | null;
}

export interface InspectionGapView {
  id: string;
  controlCode: string;
  severity: Severity;
  title: LocalizedText;
  recommendation: LocalizedText;
  status: string;
  taskId: string | null;
  taskNumber: number | null;
}

export interface InspectionDetail extends InspectionSummary {
  summary: LocalizedText | null;
  scoredAt: Date | null;
  itemsList: InspectionItemView[];
  gapsList: InspectionGapView[];
  approval: ApprovalRequestView | null;
  /** Evidence that could answer each control's requests (approved or in review). */
  candidates: Record<string, Array<{ id: string; ref: string; title: string; status: string }>>;
}

export async function getInspection(ctx: RequestContext, id: string): Promise<InspectionDetail> {
  requireRead(ctx);
  const list = await listInspections(ctx);
  const summary = list.find((r) => r.id === id);
  if (!summary) throw new NotFoundError("Inspection");
  return withContext(ctx, async (tx) => {
    const r = await tx.inspection.findUniqueOrThrow({
      where: { id },
      include: {
        items: { orderBy: { sortOrder: "asc" }, include: { control: { select: { code: true } } } },
        gaps: { orderBy: [{ createdAt: "asc" }], include: { control: { select: { code: true } } } },
      },
    });
    const controlIds = [...new Set(r.items.map((i) => i.controlId))];
    const evidenceIds = [...new Set(r.items.flatMap((i) => i.evidenceIds))];
    const [attached, links, tasks, names] = await Promise.all([
      tx.evidence.findMany({ where: { id: { in: evidenceIds } }, select: { id: true, number: true, title: true, status: true } }),
      tx.evidenceControl.findMany({
        where: { controlId: { in: controlIds }, evidence: { status: { in: ["approved", "submitted"] } } },
        select: { controlId: true, evidence: { select: { id: true, number: true, title: true, status: true } } },
      }),
      tx.task.findMany({ where: { id: { in: r.gaps.map((g) => g.taskId).filter((x): x is string => !!x) } }, select: { id: true, number: true } }),
      membershipNames(tx, r.items.map((i) => i.respondedById)),
    ]);
    const ev = (e: { id: string; number: number; title: string; status: string }) => ({ id: e.id, ref: evidenceRef(e.number), title: e.title, status: e.status });
    const candidates: InspectionDetail["candidates"] = {};
    for (const l of links) {
      const list = (candidates[l.controlId] ??= []);
      if (!list.some((x) => x.id === l.evidence.id)) list.push(ev(l.evidence));
    }
    const approval = await latestRequestFor(tx, ctx, "inspection", id);
    return {
      ...summary,
      summary: (r.summary as LocalizedText | null) ?? null,
      scoredAt: r.scoredAt,
      itemsList: r.items.map((i) => ({
        id: i.id,
        controlId: i.controlId,
        controlCode: i.control.code,
        kind: i.kind,
        prompt: i.prompt as LocalizedText,
        criterionKey: i.criterionKey,
        response: i.response,
        evidence: i.evidenceIds.map((e) => attached.find((a) => a.id === e)).filter((e): e is NonNullable<typeof e> => !!e).map(ev),
        respondedByName: i.respondedById ? (names.get(i.respondedById) ?? null) : null,
        score: i.score,
        finding: (i.finding as LocalizedText | null) ?? null,
      })),
      gapsList: r.gaps.map((g) => ({
        id: g.id,
        controlCode: g.control.code,
        severity: g.severity as Severity,
        title: g.title as LocalizedText,
        recommendation: g.recommendation as LocalizedText,
        status: g.status,
        taskId: g.taskId,
        taskNumber: tasks.find((t) => t.id === g.taskId)?.number ?? null,
      })),
      approval,
      candidates,
    };
  });
}
