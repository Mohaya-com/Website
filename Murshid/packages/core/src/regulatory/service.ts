import type { Tx } from "@murshid/db";
import { regulatoryImpact } from "@murshid/ai/prompts";
import { lt, newId, pickText, taskRef, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { runStructured } from "../ai";
import { createApprovalRequest, latestRequestFor, recordDecision, type ApprovalRequestView, type DecisionInput, type DecisionOutcome } from "../approvals";
import { hasPermission, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { retrieve, toSourceDocuments } from "../knowledge";
import { insertTask, nextNumbers } from "../tasks";

/**
 * Regulatory watch (PLAN 5.8). A compliance officer registers a circular or framework update in
 * the bank's own words; the AI proposes which controls it affects and what tasks follow; a person
 * accepts or rejects each proposal; and only when the Chief Compliance Officer approves the update
 * are tasks created, in the same transaction as the approval.
 */

export function regulatoryRef(number: number): string {
  return `REG-${String(number).padStart(4, "0")}`;
}

export const REGULATORY_STATUS_LABELS: Record<string, LocalizedText> = {
  registered: lt("مسجل", "Registered"),
  analysed: lt("محلَّل", "Analysed"),
  in_review: lt("قيد الاعتماد", "In review"),
  approved: lt("معتمد", "Approved"),
  rejected: lt("مرفوض", "Rejected"),
};

const LocalizedInput = z.object({ ar: z.string().trim().max(500), en: z.string().trim().max(500) });
const LongLocalizedInput = z.object({ ar: z.string().trim().max(6000), en: z.string().trim().max(6000) });

export const RegisterUpdateSchema = z
  .object({
    issuer: z.string().trim().min(2).max(200),
    referenceNumber: z.string().trim().max(100).nullish(),
    title: LocalizedInput,
    summary: LongLocalizedInput,
    issuedOn: z.iso.date(),
    effectiveOn: z.iso.date().nullish(),
    frameworkId: z.uuid().nullish(),
    /** official only when the summary quotes the published text; working otherwise. */
    textStatus: z.enum(["official", "working", "pending"]).default("working"),
  })
  .refine((v) => v.title.ar || v.title.en, { message: "Give the update a title", path: ["title"] })
  .refine((v) => v.summary.ar.length >= 20 || v.summary.en.length >= 20, { message: "Summarise the update in at least 20 characters", path: ["summary"] })
  .refine((v) => !v.effectiveOn || v.effectiveOn >= v.issuedOn, { message: "The effective date can't be before the issue date", path: ["effectiveOn"] });

const fill = (x: { ar: string; en: string }): LocalizedText => ({ ar: x.ar || x.en, en: x.en || x.ar });

export async function registerUpdate(ctx: RequestContext, raw: z.input<typeof RegisterUpdateSchema>): Promise<string> {
  requirePermission(ctx, "regulatory:manage");
  const input = RegisterUpdateSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    if (input.frameworkId && !(await tx.framework.findUnique({ where: { id: input.frameworkId }, select: { id: true } }))) throw new NotFoundError("Framework");
    const number = await nextNumbers(tx, ctx.tenantId, "regulatory");
    const id = newId();
    await tx.regulatoryUpdate.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number,
        issuer: input.issuer,
        referenceNumber: input.referenceNumber || null,
        title: fill(input.title),
        summary: fill(input.summary),
        issuedOn: new Date(`${input.issuedOn}T00:00:00Z`),
        effectiveOn: input.effectiveOn ? new Date(`${input.effectiveOn}T00:00:00Z`) : null,
        textStatus: input.textStatus,
        frameworkId: input.frameworkId ?? null,
        createdById: ctx.membershipId,
      },
    });
    return id;
  });
}

async function loadEditable(tx: Tx, id: string) {
  const update = await tx.regulatoryUpdate.findUnique({ where: { id } });
  if (!update) throw new NotFoundError("Regulatory update");
  if (update.status !== "registered" && update.status !== "analysed") throw new ConflictError("This update is already in review or decided");
  return update;
}

/** Asks the AI which controls the update affects. Replaces earlier undecided proposals. */
export async function analyseUpdate(ctx: RequestContext, id: string): Promise<number> {
  requirePermission(ctx, "regulatory:manage");
  const prep = await withContext(ctx, async (tx) => {
    const update = await loadEditable(tx, id);
    const frameworks = await tx.framework.findMany({
      where: update.frameworkId ? { id: update.frameworkId } : { isStub: false },
      select: { id: true, code: true },
    });
    const controls = await tx.control.findMany({
      where: { frameworkId: { in: frameworks.map((f) => f.id) } },
      orderBy: { sortOrder: "asc" },
      select: { id: true, code: true, title: true, framework: { select: { code: true } }, domain: { select: { code: true, title: true } } },
    });
    const title = update.title as LocalizedText;
    const summary = update.summary as LocalizedText;
    const chunks = await retrieve(tx, { text: `${title.en} ${summary.en}`.slice(0, 500), frameworkCodes: frameworks.map((f) => f.code), limit: 4 });
    return { update, controls, chunks, title, summary };
  });
  if (!prep.controls.length) throw new ValidationError("There are no controls to assess the update against");
  const refs = new Map(prep.controls.map((c) => [`${c.framework.code}:${c.code}`, c]));
  const run = await runStructured(
    ctx,
    regulatoryImpact,
    {
      update: {
        issuer: prep.update.issuer,
        reference: prep.update.referenceNumber,
        title: prep.title,
        summary: prep.summary,
        effectiveOn: prep.update.effectiveOn?.toISOString().slice(0, 10) ?? null,
      },
      controls: prep.controls.map((c) => ({
        ref: `${c.framework.code}:${c.code}`,
        code: c.code,
        title: pickText(c.title as LocalizedText, "en"),
        domain: `${c.domain.code} ${pickText(c.domain.title as LocalizedText, "en")}`.trim(),
      })),
      documents: toSourceDocuments(prep.chunks),
    },
    (out) => out.impacts.filter((i) => !refs.has(i.controlRef)).map((i) => `Unknown control ${i.controlRef}`),
  );
  return withContext(ctx, async (tx) => {
    await loadEditable(tx, id);
    await tx.regulatoryImpact.deleteMany({ where: { updateId: id, decision: "proposed" } });
    const kept = await tx.regulatoryImpact.findMany({ where: { updateId: id }, select: { controlRef: true, sortOrder: true } });
    const fresh = run.data.impacts.filter((i) => !kept.some((k) => k.controlRef === i.controlRef));
    const start = kept.reduce((m, k) => Math.max(m, k.sortOrder + 1), 0);
    await tx.regulatoryImpact.createMany({
      data: fresh.map((i, n) => ({
        id: newId(),
        tenantId: ctx.tenantId,
        updateId: id,
        controlId: refs.get(i.controlRef)!.id,
        controlRef: i.controlRef,
        impactType: i.impactType,
        sortOrder: start + n,
        rationale: i.rationale,
        proposedTasks: i.tasks,
      })),
    });
    await tx.regulatoryUpdate.update({
      where: { id },
      data: { status: "analysed", analysedAt: new Date(), aiInteractionId: run.interactionId, summary: prep.summary },
    });
    return fresh.length;
  });
}

export const ImpactDecisionSchema = z.object({ decision: z.enum(["accepted", "rejected", "proposed"]) });

/** Accepts or rejects one proposed impact before the update goes for approval. */
export async function decideImpact(ctx: RequestContext, impactId: string, raw: z.input<typeof ImpactDecisionSchema>): Promise<void> {
  requirePermission(ctx, "regulatory:manage");
  const input = ImpactDecisionSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const impact = await tx.regulatoryImpact.findUnique({ where: { id: impactId } });
    if (!impact) throw new NotFoundError("Regulatory impact");
    await loadEditable(tx, impact.updateId);
    await tx.regulatoryImpact.update({
      where: { id: impactId },
      data: {
        decision: input.decision,
        decidedById: input.decision === "proposed" ? null : ctx.membershipId,
        decidedAt: input.decision === "proposed" ? null : new Date(),
      },
    });
  });
}

/** Sends the accepted impacts for approval. Every proposal must have been accepted or rejected. */
export async function submitUpdate(ctx: RequestContext, id: string): Promise<string> {
  requirePermission(ctx, "regulatory:manage");
  return withContext(ctx, async (tx) => {
    const update = await loadEditable(tx, id);
    if (update.status !== "analysed") throw new ConflictError("Analyse the update before sending it for approval");
    const impacts = await tx.regulatoryImpact.findMany({ where: { updateId: id } });
    if (impacts.some((i) => i.decision === "proposed")) throw new ValidationError("Accept or reject every proposed impact first");
    const accepted = impacts.filter((i) => i.decision === "accepted");
    const title = update.title as LocalizedText;
    const request = await createApprovalRequest(tx, ctx, {
      subjectType: "regulatory_update",
      subjectId: id,
      title: lt(
        `اعتماد أثر ${regulatoryRef(update.number)}: ${title.ar} (${accepted.length} ضوابط)`,
        `Approve the impact of ${regulatoryRef(update.number)}: ${title.en} (${accepted.length} controls)`,
      ),
    });
    await tx.regulatoryUpdate.update({ where: { id }, data: { status: "in_review", approvalRequestId: request.id } });
    return request.id;
  });
}

interface ProposedTask {
  title: LocalizedText;
  description: LocalizedText;
  dueInDays: number;
  priority: "low" | "medium" | "high" | "critical";
}

/**
 * Records the CCO's decision. On approval, every accepted impact's proposed tasks are created in
 * this transaction; a rejection sends the update back for analysis and creates nothing.
 */
export async function decideUpdate(ctx: RequestContext, requestId: string, input: DecisionInput, now: Date = new Date()): Promise<DecisionOutcome> {
  return withContext(ctx, async (tx) => {
    const approval = await tx.approvalRequest.findUnique({ where: { id: requestId } });
    if (!approval || approval.subjectType !== "regulatory_update") throw new NotFoundError("Approval request");
    const outcome = await recordDecision(tx, ctx, requestId, input);
    if (!outcome.final) return outcome;
    const update = await tx.regulatoryUpdate.findUniqueOrThrow({ where: { id: outcome.subjectId } });
    if (outcome.status === "rejected") {
      await tx.regulatoryUpdate.update({ where: { id: update.id }, data: { status: "analysed", decidedAt: new Date() } });
      return outcome;
    }
    const impacts = await tx.regulatoryImpact.findMany({ where: { updateId: update.id, decision: "accepted" }, orderBy: { sortOrder: "asc" } });
    const effective = update.effectiveOn?.getTime() ?? null;
    for (const impact of impacts) {
      const created: string[] = [];
      for (const p of impact.proposedTasks as unknown as ProposedTask[]) {
        let due = now.getTime() + p.dueInDays * 86_400_000;
        // Work must finish by the effective date when there is one in the future.
        if (effective && effective > now.getTime()) due = Math.min(due, effective);
        created.push(
          await insertTask(
            tx,
            ctx,
            {
              title: { ar: p.title.ar.slice(0, 200), en: p.title.en.slice(0, 200) },
              description: {
                ar: `${p.description.ar}\n\nالمصدر: ${regulatoryRef(update.number)} (${update.issuer}${update.referenceNumber ? ` ${update.referenceNumber}` : ""}).`,
                en: `${p.description.en}\n\nSource: ${regulatoryRef(update.number)} (${update.issuer}${update.referenceNumber ? ` ${update.referenceNumber}` : ""}).`,
              },
              controlId: impact.controlId,
              priority: p.priority,
              dueDate: new Date(due).toISOString().slice(0, 10),
            },
            { authorizedBy: "approval" },
          ),
        );
      }
      await tx.regulatoryImpact.update({ where: { id: impact.id }, data: { createdTaskIds: created } });
    }
    await tx.regulatoryUpdate.update({ where: { id: update.id }, data: { status: "approved", decidedAt: new Date() } });
    return outcome;
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

const canRead = (ctx: RequestContext) => hasPermission(ctx, "report:read") || hasPermission(ctx, "regulatory:manage");

export interface RegulatorySummary {
  id: string;
  ref: string;
  issuer: string;
  referenceNumber: string | null;
  title: LocalizedText;
  textStatus: string;
  issuedOn: Date;
  effectiveOn: Date | null;
  status: string;
  impacts: number;
  accepted: number;
  tasks: number;
}

export async function listUpdates(ctx: RequestContext): Promise<RegulatorySummary[]> {
  if (!canRead(ctx)) requirePermission(ctx, "report:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.regulatoryUpdate.findMany({ orderBy: { number: "desc" }, include: { impacts: { select: { decision: true, createdTaskIds: true } } } });
    return rows.map((r) => ({
      id: r.id,
      ref: regulatoryRef(r.number),
      issuer: r.issuer,
      referenceNumber: r.referenceNumber,
      title: r.title as LocalizedText,
      textStatus: r.textStatus,
      issuedOn: r.issuedOn,
      effectiveOn: r.effectiveOn,
      status: r.status,
      impacts: r.impacts.length,
      accepted: r.impacts.filter((i) => i.decision === "accepted").length,
      tasks: r.impacts.reduce((n, i) => n + i.createdTaskIds.length, 0),
    }));
  });
}

export interface ImpactView {
  id: string;
  controlId: string | null;
  controlRef: string;
  impactType: string;
  rationale: LocalizedText;
  proposedTasks: ProposedTask[];
  decision: string;
  decidedByName: string | null;
  tasks: Array<{ id: string; ref: string }>;
}

export interface RegulatoryDetail extends RegulatorySummary {
  summary: LocalizedText;
  frameworkId: string | null;
  createdByName: string | null;
  analysedAt: Date | null;
  aiInteractionId: string | null;
  impactList: ImpactView[];
  approval: ApprovalRequestView | null;
}

export async function getUpdate(ctx: RequestContext, id: string): Promise<RegulatoryDetail> {
  if (!canRead(ctx)) requirePermission(ctx, "report:read");
  const summary = (await listUpdates(ctx)).find((u) => u.id === id);
  if (!summary) throw new NotFoundError("Regulatory update");
  return withContext(ctx, async (tx) => {
    const r = await tx.regulatoryUpdate.findUniqueOrThrow({ where: { id }, include: { impacts: { orderBy: { sortOrder: "asc" } } } });
    const taskIds = r.impacts.flatMap((i) => i.createdTaskIds);
    const [tasks, names] = await Promise.all([
      tx.task.findMany({ where: { id: { in: taskIds } }, select: { id: true, number: true } }),
      membershipNames(tx, [r.createdById, ...r.impacts.map((i) => i.decidedById)]),
    ]);
    return {
      ...summary,
      summary: r.summary as LocalizedText,
      frameworkId: r.frameworkId,
      createdByName: r.createdById ? (names.get(r.createdById) ?? null) : null,
      analysedAt: r.analysedAt,
      aiInteractionId: r.aiInteractionId,
      impactList: r.impacts.map((i) => ({
        id: i.id,
        controlId: i.controlId,
        controlRef: i.controlRef,
        impactType: i.impactType,
        rationale: i.rationale as LocalizedText,
        proposedTasks: i.proposedTasks as unknown as ProposedTask[],
        decision: i.decision,
        decidedByName: i.decidedById ? (names.get(i.decidedById) ?? null) : null,
        tasks: i.createdTaskIds.map((tid) => ({ id: tid, ref: taskRef(tasks.find((t) => t.id === tid)?.number) })),
      })),
      approval: await latestRequestFor(tx, ctx, "regulatory_update", id),
    };
  });
}
