import { Prisma, type Tx } from "@murshid/db";
import {
  cabApprovalsNeeded,
  cabOutcome,
  CHANGE_OUTCOMES,
  CHANGE_STATUSES,
  CHANGE_TYPES,
  ChangePirSchema,
  changeTransition,
  freezeApplies,
  impliedOutcome,
  itsmRef,
  needsSecurityReview,
  newId,
  nextChangeStatuses,
  OPEN_CHANGE_STATUSES,
  parseItsmRef,
  RISK_QUESTIONS,
  SCHEDULED_CHANGE_STATUSES,
  scoreRisk,
  type ChangeOutcome,
  type ChangePir,
  type ChangeStatus,
  type ChangeType,
  type LocalizedText,
  type RecordFacts,
  type RiskAnswers,
  type RiskLevel,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { enforceSod } from "../sod";
import { nextNumbers } from "../tasks";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import {
  activityOf,
  actorName,
  groupIdByCode,
  groupMemberIds,
  isGroupMember,
  logActivity,
  namesFor,
  OptionalTextSchema,
  ReasonSchema,
  requireGroup,
  requireMember,
  roleHolders,
  tenantSettings,
  type ActivityView,
} from "./common";

/**
 * Change enablement and the CAB (PLAN 4.4, docs/ARCHITECTURE.md §14). Standard changes come
 * pre-approved from templates; normal changes are assessed by the change manager, reviewed for
 * security when the risk or the CIs call for it, and approved by the CAB; emergency changes are
 * approved by the emergency CAB and reviewed afterwards. Nobody approves a change they raised.
 */

type ChangeRow = Prisma.ChangeRequestGetPayload<object>;

export function changeFacts(c: Pick<ChangeRow, "type" | "riskLevel" | "status" | "category" | "outcome">): RecordFacts {
  return { type: c.type, riskLevel: c.riskLevel, status: c.status, category: c.category, outcome: c.outcome };
}

const CHANGE_CATEGORIES = ["infrastructure", "application", "network", "database", "security", "configuration", "patch"] as const;
export { CHANGE_CATEGORIES };

const RiskAnswersSchema = z
  .object(Object.fromEntries(RISK_QUESTIONS.map((q) => [q.key, z.enum(Object.keys(q.answers) as [string, ...string[]]).optional()])))
  .partial() as z.ZodType<RiskAnswers>;

const ChangeInputSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: OptionalTextSchema,
  type: z.enum(CHANGE_TYPES),
  category: z.enum(CHANGE_CATEGORIES),
  justification: OptionalTextSchema,
  impactAssessment: OptionalTextSchema,
  riskAnswers: RiskAnswersSchema.default({}),
  implementationPlan: OptionalTextSchema,
  testPlan: OptionalTextSchema,
  rollbackPlan: OptionalTextSchema,
  plannedStart: z.coerce.date().nullable().default(null),
  plannedEnd: z.coerce.date().nullable().default(null),
  serviceId: z.uuid().nullable().default(null),
  ciIds: z.array(z.uuid()).max(30).default([]),
  groupId: z.uuid().nullable().default(null),
  implementerId: z.uuid().nullable().default(null),
  templateId: z.uuid().nullable().default(null),
  releaseId: z.uuid().nullable().default(null),
});
export type ChangeInput = z.input<typeof ChangeInputSchema>;

async function lockChange(tx: Tx, id: string): Promise<ChangeRow> {
  await tx.$queryRaw`SELECT id FROM app.change_request WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.changeRequest.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Change");
  return row;
}

function payload(c: Pick<ChangeRow, "id" | "number" | "title">, extra: Record<string, unknown> = {}) {
  return { link: `/itsm/changes/${c.id}`, recordRef: itsmRef("change", c.number), recordTitle: c.title, ...extra };
}

interface CiFacts {
  ids: string[];
  classes: string[];
  serviceIds: string[];
  securityRelevant: boolean;
}

async function ciFacts(tx: Tx, ciIds: readonly string[], serviceId: string | null): Promise<CiFacts> {
  const cis = ciIds.length
    ? await tx.configurationItem.findMany({ where: { id: { in: [...ciIds] } }, select: { id: true, ciClass: true, securityRelevant: true } })
    : [];
  if (cis.length !== new Set(ciIds).size) throw new ValidationError("Unknown configuration item", { field: "ciIds" });
  const service = serviceId ? await tx.configurationItem.findUnique({ where: { id: serviceId }, select: { ciClass: true, securityRelevant: true } }) : null;
  if (serviceId && service?.ciClass !== "business_service") throw new ValidationError("Choose a business service", { field: "serviceId" });
  return {
    ids: cis.map((c) => c.id),
    classes: [...new Set(cis.map((c) => c.ciClass))],
    serviceIds: serviceId ? [serviceId] : [],
    securityRelevant: cis.some((c) => c.securityRelevant) || !!service?.securityRelevant,
  };
}

interface Assessment {
  riskScore: number;
  riskLevel: RiskLevel;
  securityReviewRequired: boolean;
}

async function assess(tx: Tx, input: { type: ChangeType; riskAnswers: RiskAnswers; templateId: string | null }, cis: CiFacts): Promise<Assessment> {
  if (input.type === "standard") {
    if (!input.templateId) throw new ValidationError("A standard change starts from a template", { field: "templateId" });
    const template = await tx.standardChangeTemplate.findUnique({ where: { id: input.templateId } });
    if (!template || !template.isActive) throw new ValidationError("Unknown or inactive template", { field: "templateId" });
    if (template.ciClasses.length && cis.classes.some((c) => !template.ciClasses.includes(c as never)))
      throw new ValidationError("The template does not cover these configuration items", { field: "ciIds" });
    if (cis.securityRelevant) throw new ValidationError("Security-relevant items need a normal change", { field: "ciIds" });
    return { riskScore: 0, riskLevel: template.riskLevel, securityReviewRequired: false };
  }
  const risk = scoreRisk(input.riskAnswers);
  return { riskScore: risk.score, riskLevel: risk.level, securityReviewRequired: needsSecurityReview(risk.level, cis.securityRelevant) };
}

export interface ConflictReport {
  overlaps: Array<{ id: string; ref: string; title: string; start: string; end: string }>;
  freezes: Array<{ id: string; name: LocalizedText; start: string; end: string }>;
  checkedAt: string;
}

/** Changes holding an overlapping window on the same CIs, and freeze windows that apply. */
export async function detectConflicts(
  tx: Tx,
  change: { id: string; type: ChangeType; plannedStart: Date | null; plannedEnd: Date | null },
  cis: Pick<CiFacts, "ids" | "classes" | "serviceIds">,
  now: Date = new Date(),
): Promise<ConflictReport> {
  const report: ConflictReport = { overlaps: [], freezes: [], checkedAt: now.toISOString() };
  if (!change.plannedStart || !change.plannedEnd) return report;
  const window = { start: change.plannedStart, end: change.plannedEnd };
  if (cis.ids.length) {
    const others = await tx.changeRequest.findMany({
      where: {
        id: { not: change.id },
        status: { in: [...SCHEDULED_CHANGE_STATUSES, "submitted", "assessment", "cab_review"] },
        plannedStart: { lt: window.end },
        plannedEnd: { gt: window.start },
        cis: { some: { ciId: { in: cis.ids } } },
      },
      select: { id: true, number: true, title: true, plannedStart: true, plannedEnd: true },
    });
    report.overlaps = others.map((o) => ({ id: o.id, ref: itsmRef("change", o.number), title: o.title, start: o.plannedStart!.toISOString(), end: o.plannedEnd!.toISOString() }));
  }
  const freezes = await tx.freezeWindow.findMany({ where: { startsAt: { lt: window.end }, endsAt: { gt: window.start } } });
  report.freezes = freezes
    .filter((f) =>
      freezeApplies(
        { start: f.startsAt, end: f.endsAt, ciClasses: f.ciClasses, serviceIds: f.serviceIds, allowEmergency: f.allowEmergency },
        { ...window, type: change.type, ciClasses: cis.classes, serviceIds: cis.serviceIds },
      ),
    )
    .map((f) => ({ id: f.id, name: f.name as LocalizedText, start: f.startsAt.toISOString(), end: f.endsAt.toISOString() }));
  return report;
}

/** Raises a change (draft). A standard change takes its plans and risk from its template. */
export async function createChange(ctx: RequestContext, raw: ChangeInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.change:manage");
  if (!ctx.membershipId) throw new ForbiddenError("itsm.change:manage");
  const input = ChangeInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.implementerId, "implementerId")]);
    const cis = await ciFacts(tx, input.ciIds, input.serviceId);
    const assessment = await assess(tx, input, cis);
    const template = input.templateId ? await tx.standardChangeTemplate.findUnique({ where: { id: input.templateId } }) : null;
    const id = newId();
    const number = await nextNumbers(tx, ctx.tenantId, "change");
    const conflicts = await detectConflicts(tx, { id, type: input.type, plannedStart: input.plannedStart, plannedEnd: input.plannedEnd }, cis, at);
    const { ciIds, riskAnswers, ...fields } = input;
    const row = await tx.changeRequest.create({
      data: {
        ...fields,
        id,
        tenantId: ctx.tenantId,
        number,
        riskAnswers: riskAnswers as object,
        ...assessment,
        implementationPlan: input.implementationPlan ?? template?.implementationPlan ?? null,
        testPlan: input.testPlan ?? template?.testPlan ?? null,
        rollbackPlan: input.rollbackPlan ?? template?.rollbackPlan ?? null,
        requesterId: ctx.membershipId!,
        conflicts: conflicts as object,
        createdAt: at,
      },
    });
    if (ciIds.length) await tx.changeCi.createMany({ data: [...new Set(ciIds)].map((ciId) => ({ tenantId: ctx.tenantId, changeId: id, ciId })) });
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "status", data: { to: "draft" }, authorId: ctx.membershipId, at });
    await tagByRules(tx, ctx.tenantId, "change", id, changeFacts(row));
    return { id, number };
  });
}

const UpdateSchema = ChangeInputSchema.partial().omit({ type: true });
export type ChangeUpdate = z.input<typeof UpdateSchema>;

/** Edits a draft (or a change sent back to draft). Risk and conflicts are reassessed. */
export async function updateChange(ctx: RequestContext, id: string, raw: ChangeUpdate, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:manage");
  const input = UpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockChange(tx, id);
    const editable = before.status === "draft" || (before.status === "assessment" && hasPermission(ctx, "itsm.cab:manage"));
    if (!editable) throw new ConflictError("Only a draft change can be edited");
    if (before.requesterId !== ctx.membershipId && !hasPermission(ctx, "itsm.cab:manage")) throw new ForbiddenError("itsm.cab:manage");
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.implementerId, "implementerId")]);
    const currentCis = (await tx.changeCi.findMany({ where: { changeId: id }, select: { ciId: true } })).map((c) => c.ciId);
    const ciIds = input.ciIds ?? currentCis;
    const serviceId = input.serviceId !== undefined ? input.serviceId : before.serviceId;
    const cis = await ciFacts(tx, ciIds, serviceId);
    const riskAnswers = input.riskAnswers ?? (before.riskAnswers as RiskAnswers);
    const templateId = input.templateId !== undefined ? input.templateId : before.templateId;
    const assessment = await assess(tx, { type: before.type, riskAnswers, templateId }, cis);
    const plannedStart = input.plannedStart !== undefined ? input.plannedStart : before.plannedStart;
    const plannedEnd = input.plannedEnd !== undefined ? input.plannedEnd : before.plannedEnd;
    const conflicts = await detectConflicts(tx, { id, type: before.type, plannedStart, plannedEnd }, cis, at);
    const { ciIds: _ignored, riskAnswers: _answers, ...fields } = input;
    const row = await tx.changeRequest.update({
      where: { id },
      data: { ...fields, riskAnswers: riskAnswers as object, ...assessment, conflicts: conflicts as object },
    });
    if (input.ciIds) {
      await tx.changeCi.deleteMany({ where: { changeId: id } });
      if (ciIds.length) await tx.changeCi.createMany({ data: [...new Set(ciIds)].map((ciId) => ({ tenantId: ctx.tenantId, changeId: id, ciId })) });
    }
    await tagByRules(tx, ctx.tenantId, "change", id, changeFacts(row));
  });
}

const MoveSchema = z.object({
  to: z.enum(CHANGE_STATUSES),
  reason: z.string().trim().max(2000).optional(),
  outcome: z.enum(CHANGE_OUTCOMES).optional(),
});
export type ChangeMove = z.input<typeof MoveSchema>;

async function changeCiFacts(tx: Tx, change: ChangeRow): Promise<CiFacts> {
  const ids = (await tx.changeCi.findMany({ where: { changeId: change.id }, select: { ciId: true } })).map((c) => c.ciId);
  return ciFacts(tx, ids, change.serviceId);
}

async function cabGroupId(tx: Tx, type: ChangeType): Promise<string | null> {
  return groupIdByCode(tx, type === "emergency" ? "ECAB" : "CAB");
}

/** Moves a change through its type's flow. CAB approval itself is recorded with `decideChange`. */
export async function moveChange(ctx: RequestContext, id: string, raw: ChangeMove, at: Date = new Date()): Promise<ChangeStatus> {
  requirePermission(ctx, "itsm.change:read");
  const input = MoveSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const before = await lockChange(tx, id);
    const from = before.status as ChangeStatus;
    const rule = changeTransition(before.type, from, input.to);
    if (!rule) throw new ConflictError(`A ${before.type} change can't move from ${from} to ${input.to}`);
    if (rule.cabApproval) throw new ConflictError("A change is approved by CAB decisions, not by a status change");
    const manager = hasPermission(ctx, "itsm.cab:manage");
    const involved = ctx.membershipId === before.requesterId || ctx.membershipId === before.implementerId;
    if (rule.manager && !manager) throw new ForbiddenError("itsm.cab:manage");
    if (!rule.manager && !manager && !(involved && hasPermission(ctx, "itsm.change:manage"))) throw new ForbiddenError("itsm.change:manage");
    if (rule.reason && !ReasonSchema.safeParse(input.reason ?? "").success)
      throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
    if (rule.plans) {
      const missing = [
        !before.implementationPlan && "implementationPlan",
        !before.rollbackPlan && "rollbackPlan",
        before.type === "normal" && !before.testPlan && "testPlan",
      ].filter(Boolean);
      if (missing.length) throw new ValidationError("Complete the implementation, test and rollback plans", { field: missing[0], missing });
      if (before.type !== "standard" && scoreRisk(before.riskAnswers as RiskAnswers).missing.length)
        throw new ValidationError("Answer every risk question", { field: "riskAnswers" });
    }
    if (rule.window && (!before.plannedStart || !before.plannedEnd)) throw new ValidationError("Set the planned window", { field: "plannedStart" });
    if (rule.securityReview && before.securityReviewRequired && before.securityReviewStatus !== "approved")
      throw new ConflictError("The security review must approve this change first");
    const outcome: ChangeOutcome | null = impliedOutcome(input.to) ?? (rule.outcome ? (input.outcome ?? (from === "failed" ? "failed" : from === "rolled_back" ? "rolled_back" : null)) : null);
    if (rule.outcome && !outcome) throw new ValidationError("Record the outcome", { field: "outcome" });
    if (rule.pir && !before.pirCompletedAt) throw new ConflictError("Complete the post-implementation review first");

    let conflicts: ConflictReport | null = null;
    if (input.to === "scheduled" || (input.to === "implementing" && before.type === "emergency") || input.to === "submitted") {
      conflicts = await detectConflicts(tx, before, await changeCiFacts(tx, before), at);
      if (conflicts.freezes.length && input.to !== "submitted")
        throw new ConflictError("The planned window falls in a change freeze", { freezes: conflicts.freezes });
    }

    const row = await tx.changeRequest.update({
      where: { id },
      data: {
        status: input.to,
        ...(outcome ? { outcome } : {}),
        ...(conflicts ? { conflicts: conflicts as object } : {}),
        ...(input.to === "submitted" ? { submittedAt: at, securityReviewStatus: before.securityReviewRequired ? "pending" : null } : {}),
        ...(input.to === "assessment" && !before.changeManagerId ? { changeManagerId: ctx.membershipId } : {}),
        ...(input.to === "implementing" ? { actualStart: at } : {}),
        ...(input.to === "review" && !before.actualEnd ? { actualEnd: at } : {}),
        ...(input.to === "closed" ? { closedAt: at } : {}),
        ...(input.to === "draft" ? { securityReviewStatus: null } : {}),
      },
    });
    await logActivity(tx, ctx.tenantId, {
      recordType: "change",
      recordId: id,
      kind: "status",
      body: input.reason ?? null,
      data: { from, to: input.to, ...(outcome ? { outcome } : {}) },
      authorId: ctx.membershipId,
      at,
    });
    await tagByRules(tx, ctx.tenantId, "change", id, changeFacts(row));
    await notifyMove(tx, ctx, row, from, input.reason);
    return input.to;
  });
}

async function notifyMove(tx: Tx, ctx: RequestContext, row: ChangeRow, from: ChangeStatus, reason?: string): Promise<void> {
  const name = await actorName(tx, ctx);
  const to = row.status as ChangeStatus;
  if (to === "submitted") {
    const settings = await tenantSettings(tx, ctx.tenantId);
    const recipients = [...(await roleHolders(tx, "change_manager"))];
    if (row.securityReviewRequired) recipients.push(...(await groupMemberIds(tx, await groupIdByCode(tx, settings.itsm.securityReviewGroup))));
    await notify(tx, ctx.tenantId, {
      type: "itsm.change_review",
      recipientIds: recipients.filter((r) => r !== row.requesterId),
      actorId: ctx.membershipId,
      dedupeKey: `change:${row.id}:submitted:${row.submittedAt?.getTime()}`,
      payload: payload(row, { actorName: name }),
    });
  } else if (to === "cab_review") {
    const members = await groupMemberIds(tx, await cabGroupId(tx, row.type));
    await notify(tx, ctx.tenantId, {
      type: "itsm.change_review",
      recipientIds: members.filter((m) => m !== row.requesterId),
      actorId: ctx.membershipId,
      dedupeKey: `change:${row.id}:cab:${Date.now()}`,
      payload: payload(row, { actorName: name }),
    });
  } else if (["rejected", "scheduled", "closed"].includes(to) || (to === "draft" && from !== "draft")) {
    await notify(tx, ctx.tenantId, {
      type: "itsm.change_decided",
      recipientIds: [row.requesterId, row.implementerId],
      actorId: ctx.membershipId,
      dedupeKey: `change:${row.id}:${to}:${Date.now()}`,
      payload: payload(row, { actorName: name, status: to, ...(reason ? { reason } : {}) }),
    });
  }
}

const SecurityReviewSchema = z.object({ decision: z.enum(["approve", "reject"]), notes: z.string().trim().min(1).max(4000) });

/** Records the security review: a member of the security review group, never the requester. */
export async function reviewChangeSecurity(ctx: RequestContext, id: string, raw: z.input<typeof SecurityReviewSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:read");
  const input = SecurityReviewSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockChange(tx, id);
    if (!before.securityReviewRequired) throw new ConflictError("This change does not need a security review");
    if (!["submitted", "assessment", "cab_review"].includes(before.status)) throw new ConflictError("The security review happens before approval");
    const settings = await tenantSettings(tx, ctx.tenantId);
    const group = await groupIdByCode(tx, settings.itsm.securityReviewGroup);
    if (!(await isGroupMember(tx, group, ctx.membershipId))) throw new ForbiddenError("itsm.change:approve");
    await enforceSod(tx, ctx, { rule: "change_requester_approver", conflictingIds: [before.requesterId], entityType: "change_request", entityId: id });
    await tx.changeApproval.create({
      data: { id: newId(), tenantId: ctx.tenantId, changeId: id, approverId: ctx.membershipId!, role: "security", decision: input.decision, reason: input.notes, createdAt: at },
    });
    await tx.changeRequest.update({
      where: { id },
      data: {
        securityReviewStatus: input.decision === "approve" ? "approved" : "rejected",
        securityReviewerId: ctx.membershipId,
        securityReviewedAt: at,
        securityReviewNotes: input.notes,
      },
    });
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "approval", body: input.notes, data: { role: "security", decision: input.decision }, authorId: ctx.membershipId, at });
  });
}

const DecisionSchema = z
  .object({ decision: z.enum(["approve", "reject", "abstain"]), reason: z.string().trim().max(2000).default(""), meetingId: z.uuid().nullable().default(null) })
  .refine((d) => d.decision !== "reject" || d.reason.length >= 10, { message: "Give a reason of at least 10 characters", path: ["reason"] });
export type ChangeDecisionInput = z.input<typeof DecisionSchema>;

/**
 * A CAB (or ECAB) member's vote. The change is approved once it has enough approvals for its
 * type and risk, rejected on any rejection. The requester can't vote on their own change.
 */
export async function decideChange(ctx: RequestContext, id: string, raw: ChangeDecisionInput, at: Date = new Date()): Promise<ChangeStatus> {
  requirePermission(ctx, "itsm.change:approve");
  const input = DecisionSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const before = await lockChange(tx, id);
    if (before.status !== "cab_review") throw new ConflictError("This change is not awaiting a CAB decision");
    await enforceSod(tx, ctx, { rule: "change_requester_approver", conflictingIds: [before.requesterId], entityType: "change_request", entityId: id });
    const group = await cabGroupId(tx, before.type);
    if (!(await isGroupMember(tx, group, ctx.membershipId))) throw new ForbiddenError("itsm.change:approve");
    const role = before.type === "emergency" ? "ecab" : "cab";
    const since = (await tx.itsmActivity.findFirst({
      where: { recordType: "change", recordId: id, kind: "status", data: { path: ["to"], equals: "cab_review" } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }))?.createdAt;
    const votes = await tx.changeApproval.findMany({ where: { changeId: id, role, ...(since ? { createdAt: { gte: since } } : {}) } });
    if (votes.some((v) => v.approverId === ctx.membershipId)) throw new ConflictError("You have already voted on this change");
    if (input.meetingId) {
      const item = await tx.cabAgendaItem.findUnique({ where: { meetingId_changeId: { meetingId: input.meetingId, changeId: id } } });
      if (!item) throw new ValidationError("This change is not on that meeting's agenda", { field: "meetingId" });
    }
    await tx.changeApproval.create({
      data: { id: newId(), tenantId: ctx.tenantId, changeId: id, meetingId: input.meetingId, approverId: ctx.membershipId!, role, decision: input.decision, reason: input.reason || null, createdAt: at },
    });
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "approval", body: input.reason || null, data: { role, decision: input.decision }, authorId: ctx.membershipId, at });
    const outcome = cabOutcome(before.type, before.riskLevel, [
      ...votes.map((v) => ({ approverId: v.approverId, decision: v.decision as "approve" | "reject" | "abstain" })),
      { approverId: ctx.membershipId!, decision: input.decision },
    ]);
    if (outcome === "pending") return before.status as ChangeStatus;
    const status: ChangeStatus = outcome;
    const row = await tx.changeRequest.update({ where: { id }, data: { status, ...(status === "approved" ? { approvedAt: at } : {}) } });
    await tx.cabAgendaItem.updateMany({ where: { changeId: id, outcome: null }, data: { outcome: status } });
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "status", data: { from: "cab_review", to: status, by: role }, authorId: ctx.membershipId, at });
    await tagByRules(tx, ctx.tenantId, "change", id, changeFacts(row));
    await notify(tx, ctx.tenantId, {
      type: "itsm.change_decided",
      recipientIds: [row.requesterId, row.implementerId, row.changeManagerId],
      actorId: ctx.membershipId,
      dedupeKey: `change:${id}:${status}:${at.getTime()}`,
      payload: payload(row, { actorName: await actorName(tx, ctx), status, ...(input.reason ? { reason: input.reason } : {}) }),
    });
    return status;
  });
}

/** Records the post-implementation review (required to close). */
export async function saveChangeReview(ctx: RequestContext, id: string, raw: z.input<typeof ChangePirSchema>, at: Date = new Date()): Promise<void> {
  const pir: ChangePir = ChangePirSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockChange(tx, id);
    if (before.status !== "review") throw new ConflictError("The review happens after implementation");
    const allowed = hasPermission(ctx, "itsm.cab:manage") || (hasPermission(ctx, "itsm.change:manage") && (ctx.membershipId === before.implementerId || ctx.membershipId === before.requesterId));
    if (!allowed) throw new ForbiddenError("itsm.cab:manage");
    await tx.changeRequest.update({ where: { id }, data: { pir: pir as object, pirCompletedAt: at, pirById: ctx.membershipId } });
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "update", data: { field: "pir", objectivesMet: pir.objectivesMet }, authorId: ctx.membershipId, at });
  });
}

export async function commentOnChange(ctx: RequestContext, id: string, body: string): Promise<void> {
  requirePermission(ctx, "itsm.change:read");
  const text = z.string().trim().min(1).max(8000).parse(body);
  await withContext(ctx, async (tx) => {
    const row = await tx.changeRequest.findUnique({ where: { id }, select: { id: true } });
    if (!row) throw new NotFoundError("Change");
    await logActivity(tx, ctx.tenantId, { recordType: "change", recordId: id, kind: "comment", body: text, authorId: ctx.membershipId });
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface ChangeListItem {
  id: string;
  ref: string;
  title: string;
  type: ChangeType;
  status: ChangeStatus;
  riskLevel: RiskLevel;
  plannedStart: string | null;
  plannedEnd: string | null;
  requesterName: string | null;
  hasConflicts: boolean;
}

export async function listChanges(
  ctx: RequestContext,
  filter: { status?: "open" | "all" | ChangeStatus; type?: ChangeType; q?: string; awaitingMe?: boolean } = {},
): Promise<ChangeListItem[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const where: Prisma.ChangeRequestWhereInput = {};
    if (!filter.status || filter.status === "open") where.status = { in: [...OPEN_CHANGE_STATUSES] };
    else if (filter.status !== "all") where.status = filter.status;
    if (filter.type) where.type = filter.type;
    if (filter.awaitingMe) where.status = "cab_review";
    const q = filter.q?.trim();
    if (q) {
      const ref = parseItsmRef(q);
      where.OR = [{ title: { contains: q, mode: "insensitive" } }, ...(ref?.kind === "change" ? [{ number: ref.number }] : [])];
    }
    const rows = await tx.changeRequest.findMany({ where, orderBy: [{ plannedStart: { sort: "desc", nulls: "first" } }, { number: "desc" }], take: 200 });
    const names = await namesFor(tx, rows.map((r) => r.requesterId), []);
    return rows.map((r) => {
      const conflicts = r.conflicts as ConflictReport | null;
      return {
        id: r.id,
        ref: itsmRef("change", r.number),
        title: r.title,
        type: r.type,
        status: r.status as ChangeStatus,
        riskLevel: r.riskLevel,
        plannedStart: r.plannedStart?.toISOString() ?? null,
        plannedEnd: r.plannedEnd?.toISOString() ?? null,
        requesterName: names.people.get(r.requesterId) ?? null,
        hasConflicts: !!conflicts && (conflicts.overlaps.length > 0 || conflicts.freezes.length > 0),
      };
    });
  });
}

export interface ChangeDetail {
  id: string;
  ref: string;
  title: string;
  description: string | null;
  type: ChangeType;
  category: string;
  status: ChangeStatus;
  justification: string | null;
  impactAssessment: string | null;
  riskAnswers: RiskAnswers;
  riskScore: number;
  riskLevel: RiskLevel;
  implementationPlan: string | null;
  testPlan: string | null;
  rollbackPlan: string | null;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  security: { required: boolean; status: string | null; reviewerName: string | null; notes: string | null; reviewedAt: string | null };
  requester: { id: string; name: string };
  implementer: { id: string; name: string } | null;
  changeManager: { id: string; name: string } | null;
  group: { id: string; name: { ar: string; en: string } } | null;
  service: { id: string; name: string } | null;
  cis: Array<{ id: string; name: string; ciClass: string; securityRelevant: boolean }>;
  template: { id: string; code: string; name: LocalizedText } | null;
  release: { id: string; ref: string; name: string } | null;
  conflicts: ConflictReport | null;
  outcome: ChangeOutcome | null;
  pir: ChangePir | null;
  approvals: Array<{ approverName: string; role: string; decision: string; reason: string | null; at: string }>;
  approvalsNeeded: number;
  meetings: Array<{ id: string; ref: string; scheduledAt: string; outcome: string | null }>;
  causedIncidents: Array<{ id: string; ref: string; title: string }>;
  activity: ActivityView[];
  tags: ControlTagView[];
  next: ChangeStatus[];
  can: { edit: boolean; manage: boolean; vote: boolean; securityReview: boolean; review: boolean };
}

export async function getChange(ctx: RequestContext, id: string): Promise<ChangeDetail> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const row = await tx.changeRequest.findUnique({
      where: { id },
      include: {
        cis: { include: { ci: { select: { id: true, name: true, ciClass: true, securityRelevant: true } } } },
        approvals: { orderBy: { createdAt: "asc" } },
        agenda: { include: { meeting: { select: { id: true, number: true, scheduledAt: true } } } },
        template: { select: { id: true, code: true, name: true } },
        release: { select: { id: true, number: true, name: true } },
      },
    });
    if (!row) throw new NotFoundError("Change");
    const settings = await tenantSettings(tx, ctx.tenantId);
    const [names, service, activity, tags, caused, cabGroup, securityGroup] = await Promise.all([
      namesFor(tx, [row.requesterId, row.implementerId, row.changeManagerId, row.securityReviewerId, ...row.approvals.map((a) => a.approverId)], [row.groupId]),
      row.serviceId ? tx.configurationItem.findUnique({ where: { id: row.serviceId }, select: { id: true, name: true } }) : null,
      activityOf(tx, "change", id),
      tagsOf(tx, "change", id),
      tx.incident.findMany({ where: { causedByChangeId: id }, select: { id: true, number: true, title: true } }),
      cabGroupId(tx, row.type),
      groupIdByCode(tx, settings.itsm.securityReviewGroup),
    ]);
    const me = ctx.membershipId;
    const manager = hasPermission(ctx, "itsm.cab:manage");
    const involved = me === row.requesterId || me === row.implementerId;
    const nameOf = (pid: string | null) => (pid ? { id: pid, name: names.people.get(pid) ?? "" } : null);
    const group = row.groupId ? names.groups.get(row.groupId) : undefined;
    const canVote =
      row.status === "cab_review" && me !== row.requesterId && hasPermission(ctx, "itsm.change:approve") && (await isGroupMember(tx, cabGroup, me));
    const canSecurity =
      row.securityReviewRequired && row.securityReviewStatus === "pending" && me !== row.requesterId && (await isGroupMember(tx, securityGroup, me));
    return {
      id: row.id,
      ref: itsmRef("change", row.number),
      title: row.title,
      description: row.description,
      type: row.type,
      category: row.category,
      status: row.status as ChangeStatus,
      justification: row.justification,
      impactAssessment: row.impactAssessment,
      riskAnswers: row.riskAnswers as RiskAnswers,
      riskScore: row.riskScore,
      riskLevel: row.riskLevel,
      implementationPlan: row.implementationPlan,
      testPlan: row.testPlan,
      rollbackPlan: row.rollbackPlan,
      plannedStart: row.plannedStart?.toISOString() ?? null,
      plannedEnd: row.plannedEnd?.toISOString() ?? null,
      actualStart: row.actualStart?.toISOString() ?? null,
      actualEnd: row.actualEnd?.toISOString() ?? null,
      security: {
        required: row.securityReviewRequired,
        status: row.securityReviewStatus,
        reviewerName: row.securityReviewerId ? (names.people.get(row.securityReviewerId) ?? null) : null,
        notes: row.securityReviewNotes,
        reviewedAt: row.securityReviewedAt?.toISOString() ?? null,
      },
      requester: nameOf(row.requesterId)!,
      implementer: nameOf(row.implementerId),
      changeManager: nameOf(row.changeManagerId),
      group: row.groupId && group ? { id: row.groupId, name: group.name } : null,
      service,
      cis: row.cis.map((c) => c.ci),
      template: row.template ? { id: row.template.id, code: row.template.code, name: row.template.name as LocalizedText } : null,
      release: row.release ? { id: row.release.id, ref: itsmRef("release", row.release.number), name: row.release.name } : null,
      conflicts: (row.conflicts as ConflictReport | null) ?? null,
      outcome: row.outcome as ChangeOutcome | null,
      pir: (row.pir as ChangePir | null) ?? null,
      approvals: row.approvals.map((a) => ({
        approverName: names.people.get(a.approverId) ?? "",
        role: a.role,
        decision: a.decision,
        reason: a.reason,
        at: a.createdAt.toISOString(),
      })),
      approvalsNeeded: cabApprovalsNeeded(row.type, row.riskLevel),
      meetings: row.agenda.map((a) => ({ id: a.meeting.id, ref: itsmRef("cab", a.meeting.number), scheduledAt: a.meeting.scheduledAt.toISOString(), outcome: a.outcome })),
      causedIncidents: caused.map((i) => ({ id: i.id, ref: itsmRef("incident", i.number), title: i.title })),
      activity,
      tags,
      next: nextChangeStatuses(row.type, row.status as ChangeStatus).filter((s) => s !== "approved"),
      can: {
        edit: (row.status === "draft" && (involved || manager)) || (row.status === "assessment" && manager),
        manage: manager,
        vote: canVote,
        securityReview: canSecurity,
        review: row.status === "review" && (manager || involved),
      },
    };
  });
}
