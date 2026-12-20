import { Prisma, withTenant, type Tx } from "@murshid/db";
import {
  ApprovalStepsSchema,
  CatalogFormSchema,
  itsmRef,
  LocalizedTextSchema,
  newId,
  nextRequestStatuses,
  OPEN_REQUEST_STATUSES,
  parseItsmRef,
  REQUEST_STATUSES,
  requestTransition,
  validateAnswers,
  type ApprovalStep,
  type CatalogAnswers,
  type CatalogField,
  type FieldError,
  type LocalizedText,
  type RecordFacts,
  type RequestStatus,
} from "@murshid/shared";
import { z } from "zod";
import {
  cancelApprovalRequests,
  createApprovalRequest,
  latestRequestFor,
  recordDecision,
  type ApprovalRequestView,
  type DecisionInput,
  type DecisionOutcome,
} from "../approvals";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { nextNumbers } from "../tasks";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import {
  activityOf,
  actorName,
  groupMemberIds,
  isGroupMember,
  logActivity,
  namesFor,
  ReasonSchema,
  requireGroup,
  requireMember,
  roleHolders,
  systemContext,
  tenantSettings,
  type ActivityView,
} from "./common";
import { slaClocks, startSla, syncSla, type SlaClockView } from "./sla";

/**
 * The service catalog and service requests (PLAN 4.6). Each catalog item has a form (JSON
 * fields), optional approval steps and a fulfilment group. Requests with steps go through the
 * generic approval engine; the fulfilment clock pauses while a request waits for approval.
 */

type RequestRow = Prisma.ServiceRequestGetPayload<object>;
type ItemRow = Prisma.CatalogItemGetPayload<object>;

export function requestFacts(r: Pick<RequestRow, "status">, item: Pick<ItemRow, "code" | "category">): RecordFacts {
  return { status: r.status, item: item.code, category: item.category };
}

// ─── Catalog ─────────────────────────────────────────────────────────────────

export const CATALOG_CATEGORIES = ["access", "hardware", "software", "network", "data", "other"] as const;

const CatalogItemSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9-]{1,29}$/, "Use capital letters, digits and hyphens"),
  name: LocalizedTextSchema,
  description: LocalizedTextSchema,
  category: z.enum(CATALOG_CATEGORIES),
  form: CatalogFormSchema.default([]),
  approvalSteps: z.union([z.array(z.never()).length(0), ApprovalStepsSchema]).default([]),
  fulfilmentGroupId: z.uuid().nullable().default(null),
  expectedDays: z.coerce.number().int().min(1).max(90).nullable().default(null),
  position: z.coerce.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
export type CatalogItemInput = z.input<typeof CatalogItemSchema>;

export interface CatalogItemView {
  id: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  category: string;
  form: CatalogField[];
  approvalSteps: ApprovalStep[];
  fulfilmentGroupId: string | null;
  fulfilmentGroupName: LocalizedText | null;
  expectedDays: number | null;
  position: number;
  isActive: boolean;
}

function itemView(row: ItemRow, groups: Map<string, { code: string; name: LocalizedText }>): CatalogItemView {
  return {
    id: row.id,
    code: row.code,
    name: row.name as LocalizedText,
    description: row.description as LocalizedText,
    category: row.category,
    form: CatalogFormSchema.parse(row.form),
    approvalSteps: (row.approvalSteps as ApprovalStep[]) ?? [],
    fulfilmentGroupId: row.fulfilmentGroupId,
    fulfilmentGroupName: row.fulfilmentGroupId ? (groups.get(row.fulfilmentGroupId)?.name ?? null) : null,
    expectedDays: row.expectedDays,
    position: row.position,
    isActive: row.isActive,
  };
}

/** Creates (id null) or updates a catalog item. */
export async function saveCatalogItem(ctx: RequestContext, id: string | null, raw: CatalogItemInput): Promise<{ id: string }> {
  requirePermission(ctx, "itsm.catalog:manage");
  const input = CatalogItemSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await requireGroup(tx, input.fulfilmentGroupId, "fulfilmentGroupId");
    const clash = await tx.catalogItem.findFirst({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (clash) throw new ConflictError("Another catalog item has this code");
    const data = { ...input, form: input.form as object[], approvalSteps: input.approvalSteps as object[] };
    if (id) {
      const existing = await tx.catalogItem.findUnique({ where: { id }, select: { id: true } });
      if (!existing) throw new NotFoundError("Catalog item");
      await tx.catalogItem.update({ where: { id }, data });
      return { id };
    }
    const row = await tx.catalogItem.create({ data: { id: newId(), tenantId: ctx.tenantId, ...data } });
    return { id: row.id };
  });
}

/** The catalog as the portal shows it; managers also see inactive items. */
export async function listCatalog(ctx: RequestContext, opts: { includeInactive?: boolean } = {}): Promise<CatalogItemView[]> {
  requirePermission(ctx, "itsm.request:submit");
  const all = !!opts.includeInactive && hasPermission(ctx, "itsm.catalog:manage");
  return withContext(ctx, async (tx) => {
    const rows = await tx.catalogItem.findMany({ where: all ? {} : { isActive: true }, orderBy: [{ position: "asc" }, { code: "asc" }] });
    const { groups } = await namesFor(tx, [], rows.map((r) => r.fulfilmentGroupId));
    return rows.map((r) => itemView(r, groups));
  });
}

export async function getCatalogItem(ctx: RequestContext, id: string): Promise<CatalogItemView> {
  requirePermission(ctx, "itsm.request:submit");
  return withContext(ctx, async (tx) => {
    const row = await tx.catalogItem.findUnique({ where: { id } });
    if (!row || (!row.isActive && !hasPermission(ctx, "itsm.catalog:manage"))) throw new NotFoundError("Catalog item");
    const { groups } = await namesFor(tx, [], [row.fulfilmentGroupId]);
    return itemView(row, groups);
  });
}

// ─── Requests ────────────────────────────────────────────────────────────────

/** The answers don't fit the item's form; `fields` maps each field key to its problem. */
export class InvalidAnswersError extends AppError {
  constructor(public readonly fields: Record<string, FieldError>) {
    super("invalid_answers", 422, "Some answers need attention", { details: { fields } });
  }
}

const SubmitSchema = z.object({
  itemId: z.uuid(),
  forId: z.uuid().nullable().default(null),
  answers: z.record(z.string(), z.unknown()).default({}),
});
export type SubmitRequestInput = z.input<typeof SubmitSchema>;

async function lockRequest(tx: Tx, id: string): Promise<RequestRow> {
  await tx.$queryRaw`SELECT id FROM app.service_request WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.serviceRequest.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Service request");
  return row;
}

function canRead(ctx: RequestContext, r: Pick<RequestRow, "requesterId" | "forId">): boolean {
  return hasPermission(ctx, "itsm.request:manage") || (!!ctx.membershipId && (r.requesterId === ctx.membershipId || r.forId === ctx.membershipId));
}

function payload(r: Pick<RequestRow, "id" | "number">, item: Pick<ItemRow, "name">, extra: Record<string, unknown> = {}) {
  const name = item.name as LocalizedText;
  return { link: `/itsm/requests/${r.id}`, recordRef: itsmRef("request", r.number), recordTitle: name.ar || name.en, ...extra };
}

/** Approvers of a step: holders of its roles, minus the requester (who can never decide). */
async function stepApprovers(tx: Tx, step: ApprovalStep | undefined, requesterId: string): Promise<string[]> {
  if (!step) return [];
  const ids = new Set<string>();
  for (const key of step.roleKeys) for (const id of await roleHolders(tx, key)) ids.add(id);
  ids.delete(requesterId);
  return [...ids];
}

async function notifyApprovers(tx: Tx, ctx: RequestContext, r: RequestRow, item: ItemRow, step: ApprovalStep | undefined, stepIndex: number) {
  await notify(tx, ctx.tenantId, {
    type: "approval.requested",
    recipientIds: await stepApprovers(tx, step, r.requesterId),
    actorId: ctx.membershipId,
    dedupeKey: `request:${r.id}:approval:${r.approvalRequestId}:${stepIndex}`,
    payload: { ...payload(r, item), link: "/approvals", actorName: await actorName(tx, ctx) },
  });
}

async function notifyFulfilment(tx: Tx, ctx: RequestContext, r: RequestRow, item: ItemRow) {
  const recipients = r.assigneeId ? [r.assigneeId] : await groupMemberIds(tx, r.groupId, "lead");
  await notify(tx, ctx.tenantId, {
    type: "itsm.request_assigned",
    recipientIds: recipients,
    actorId: ctx.membershipId,
    dedupeKey: `request:${r.id}:assigned:${r.assigneeId ?? r.groupId}:${Date.now()}`,
    payload: payload(r, item, { actorName: await actorName(tx, ctx) }),
  });
}

async function notifyRequester(tx: Tx, ctx: RequestContext, r: RequestRow, item: ItemRow, reason?: string | null) {
  const recipients = [...new Set([r.requesterId, r.forId].filter((id): id is string => !!id && id !== ctx.membershipId))];
  await notify(tx, ctx.tenantId, {
    type: "itsm.request_update",
    recipientIds: recipients,
    actorId: ctx.membershipId,
    dedupeKey: `request:${r.id}:status:${r.status}:${Date.now()}`,
    payload: payload(r, item, { status: r.status, ...(reason ? { reason } : {}) }),
  });
}

/** Submits a request from the portal. Items with approval steps wait for approval first. */
export async function submitRequest(ctx: RequestContext, raw: SubmitRequestInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.request:submit");
  const input = SubmitSchema.parse(raw);
  if (!ctx.membershipId) throw new ValidationError("Only tenant members can submit requests");
  const requesterId = ctx.membershipId;
  return withContext(ctx, async (tx) => {
    const item = await tx.catalogItem.findUnique({ where: { id: input.itemId } });
    if (!item || !item.isActive) throw new NotFoundError("Catalog item");
    await requireMember(tx, input.forId, "forId");
    const checked = validateAnswers(CatalogFormSchema.parse(item.form), input.answers);
    if (!checked.ok) throw new InvalidAnswersError(checked.errors);

    const steps = (item.approvalSteps as ApprovalStep[]) ?? [];
    const status: RequestStatus = steps.length ? "pending_approval" : "submitted";
    const number = await nextNumbers(tx, ctx.tenantId, "request");
    const id = newId();
    let row = await tx.serviceRequest.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number,
        itemId: item.id,
        requesterId,
        forId: input.forId && input.forId !== requesterId ? input.forId : null,
        answers: checked.answers,
        status,
        groupId: item.fulfilmentGroupId,
        createdAt: at,
      },
    });
    if (steps.length) {
      const name = item.name as LocalizedText;
      const approval = await createApprovalRequest(tx, ctx, {
        subjectType: "service_request",
        subjectId: id,
        title: { ar: `${itsmRef("request", number)}: ${name.ar}`, en: `${itsmRef("request", number)}: ${name.en}` },
        steps,
      });
      row = await tx.serviceRequest.update({ where: { id }, data: { approvalRequestId: approval.id } });
    }
    await startSla(tx, ctx.tenantId, { recordType: "request", recordId: id, itemCode: item.code, status }, at);
    await logActivity(tx, ctx.tenantId, { recordType: "request", recordId: id, kind: "status", data: { to: status }, authorId: requesterId, at });
    await tagByRules(tx, ctx.tenantId, "request", id, requestFacts(row, item));
    if (steps.length) await notifyApprovers(tx, ctx, row, item, steps[0], 0);
    else await notifyFulfilment(tx, ctx, row, item);
    return { id, number };
  });
}

/**
 * Applies an approver's decision (called from the approvals inbox). Approval sends the request to
 * its fulfilment group and restarts the clock; rejection closes it.
 */
export async function decideServiceRequest(ctx: RequestContext, requestId: string, input: DecisionInput, at: Date = new Date()): Promise<DecisionOutcome> {
  return withContext(
    ctx,
    async (tx) => {
      const approval = await tx.approvalRequest.findUnique({ where: { id: requestId }, select: { subjectType: true, subjectId: true } });
      if (!approval || approval.subjectType !== "service_request") throw new NotFoundError("Approval request");
      const before = await lockRequest(tx, approval.subjectId);
      if (before.status !== "pending_approval") throw new ConflictError("This request is not awaiting approval");
      const item = await tx.catalogItem.findUniqueOrThrow({ where: { id: before.itemId } });

      const outcome = await recordDecision(tx, ctx, requestId, input);
      if (!outcome.final) {
        const steps = (item.approvalSteps as ApprovalStep[]) ?? [];
        const request = await tx.approvalRequest.findUniqueOrThrow({ where: { id: requestId }, select: { steps: true } });
        await notifyApprovers(tx, ctx, before, item, (request.steps as ApprovalStep[])[outcome.currentStep] ?? steps[outcome.currentStep], outcome.currentStep);
        return outcome;
      }
      const to: RequestStatus = outcome.status === "approved" ? "approved" : "rejected";
      const row = await tx.serviceRequest.update({ where: { id: before.id }, data: { status: to, ...(to === "rejected" ? { closedAt: at } : {}) } });
      await syncSla(tx, "request", row.id, { status: to, cancelled: to === "rejected" }, at);
      const reason = DecisionReason.parse(input).reason || null;
      await logActivity(tx, ctx.tenantId, { recordType: "request", recordId: row.id, kind: "status", body: reason, data: { from: before.status, to }, authorId: ctx.membershipId, at });
      await tagByRules(tx, ctx.tenantId, "request", row.id, requestFacts(row, item));
      await notifyRequester(tx, ctx, row, item, reason);
      if (to === "approved") await notifyFulfilment(tx, ctx, row, item);
      return outcome;
    },
    { reason: "Service request approval decision" },
  );
}

const DecisionReason = z.object({ reason: z.string().trim().max(2000).default("") });

const AssignSchema = z.object({ groupId: z.uuid().nullable().default(null), assigneeId: z.uuid().nullable().default(null) });

export async function assignRequest(ctx: RequestContext, id: string, raw: z.input<typeof AssignSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.request:manage");
  const input = AssignSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockRequest(tx, id);
    if (!OPEN_REQUEST_STATUSES.includes(before.status as RequestStatus)) throw new ConflictError("Only an open request can be assigned");
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.assigneeId, "assigneeId")]);
    if (input.assigneeId && input.groupId && !(await isGroupMember(tx, input.groupId, input.assigneeId)))
      throw new ValidationError("The assignee is not in the fulfilment group", { field: "assigneeId" });
    if (before.groupId === input.groupId && before.assigneeId === input.assigneeId) return;
    const row = await tx.serviceRequest.update({ where: { id }, data: { groupId: input.groupId, assigneeId: input.assigneeId } });
    await logActivity(tx, ctx.tenantId, {
      recordType: "request",
      recordId: id,
      kind: "assignment",
      data: { groupId: input.groupId, assigneeId: input.assigneeId, fromGroupId: before.groupId, fromAssigneeId: before.assigneeId },
      authorId: ctx.membershipId,
      at,
    });
    const item = await tx.catalogItem.findUniqueOrThrow({ where: { id: row.itemId } });
    await notifyFulfilment(tx, ctx, row, item);
  });
}

const MoveSchema = z.object({
  to: z.enum(REQUEST_STATUSES),
  reason: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(4000).optional(),
});
export type RequestMove = z.input<typeof MoveSchema>;

/** Moves a request. Requesters may cancel their own open requests; everything else is the fulfilment team's. */
export async function moveRequest(ctx: RequestContext, id: string, raw: RequestMove, at: Date = new Date()): Promise<RequestStatus> {
  const input = MoveSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const before = await lockRequest(tx, id);
    const from = before.status as RequestStatus;
    const ownCancel = input.to === "cancelled" && !!ctx.membershipId && before.requesterId === ctx.membershipId;
    if (!ownCancel) requirePermission(ctx, "itsm.request:manage");
    else if (!canRead(ctx, before)) throw new NotFoundError("Service request");
    const rule = requestTransition(from, input.to);
    if (!rule) throw new ConflictError(`A request can't move from ${from} to ${input.to}`);
    if (rule.reason && !ReasonSchema.safeParse(input.reason ?? "").success)
      throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
    if (input.to === "fulfilled" && !input.notes) throw new ValidationError("Say what was done", { field: "notes" });

    let assigneeId = before.assigneeId;
    if (rule.assignee && !assigneeId) {
      if (!ctx.membershipId) throw new ValidationError("Assign the request first", { field: "assigneeId" });
      assigneeId = ctx.membershipId;
    }
    const reopened = from === "fulfilled" && input.to === "in_fulfilment";
    const row = await tx.serviceRequest.update({
      where: { id },
      data: {
        status: input.to,
        assigneeId,
        ...(input.to === "fulfilled" ? { fulfilledAt: at, fulfilmentNotes: input.notes } : {}),
        ...(reopened ? { fulfilledAt: null } : {}),
        ...(input.to === "closed" || input.to === "cancelled" ? { closedAt: at } : {}),
      },
    });
    if (input.to === "cancelled") await cancelApprovalRequests(tx, "service_request", id);
    await syncSla(tx, "request", id, { status: input.to, resolved: input.to === "fulfilled", reopened, cancelled: input.to === "cancelled" }, at);
    await logActivity(tx, ctx.tenantId, {
      recordType: "request",
      recordId: id,
      kind: "status",
      body: input.reason ?? input.notes ?? null,
      data: { from, to: input.to },
      authorId: ctx.membershipId,
      at,
    });
    const item = await tx.catalogItem.findUniqueOrThrow({ where: { id: row.itemId } });
    await tagByRules(tx, ctx.tenantId, "request", id, requestFacts(row, item));
    if (["fulfilled", "cancelled", "closed"].includes(input.to) || reopened) await notifyRequester(tx, ctx, row, item, input.reason ?? input.notes);
    return input.to;
  });
}

const CommentSchema = z.object({ body: z.string().trim().min(1).max(8000), internal: z.boolean().default(false) });

/** A comment the requester sees, or a work note for the fulfilment team. */
export async function commentOnRequest(ctx: RequestContext, id: string, raw: z.input<typeof CommentSchema>): Promise<void> {
  const input = CommentSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const row = await tx.serviceRequest.findUnique({ where: { id } });
    if (!row || !canRead(ctx, row)) throw new NotFoundError("Service request");
    if (input.internal) requirePermission(ctx, "itsm.request:manage");
    await logActivity(tx, ctx.tenantId, { recordType: "request", recordId: id, kind: input.internal ? "work_note" : "comment", body: input.body, authorId: ctx.membershipId });
  });
}

export interface RequestFilter {
  q?: string;
  status?: RequestStatus | "open";
  mine?: boolean;
  groupId?: string;
  assigneeId?: string;
  page?: number;
  pageSize?: number;
}

export interface RequestListItem {
  id: string;
  ref: string;
  itemName: LocalizedText;
  status: RequestStatus;
  requesterName: string | null;
  groupName: LocalizedText | null;
  assigneeName: string | null;
  createdAt: string;
  slaBreached: boolean;
  slaAtRisk: boolean;
}

/** Requests the viewer may see: their own, or all of them for the fulfilment team. */
export async function listRequests(ctx: RequestContext, filter: RequestFilter = {}): Promise<{ items: RequestListItem[]; total: number }> {
  requirePermission(ctx, "itsm.request:submit");
  const pageSize = Math.min(filter.pageSize ?? 25, 100);
  const page = Math.max(filter.page ?? 1, 1);
  const mine = filter.mine || !hasPermission(ctx, "itsm.request:manage");
  return withContext(ctx, async (tx) => {
    const ref = filter.q ? parseItsmRef(filter.q) : null;
    const where: Prisma.ServiceRequestWhereInput = {
      ...(mine ? { OR: [{ requesterId: ctx.membershipId ?? "" }, { forId: ctx.membershipId ?? "" }] } : {}),
      ...(filter.status === "open" ? { status: { in: [...OPEN_REQUEST_STATUSES] } } : filter.status ? { status: filter.status } : {}),
      ...(filter.groupId ? { groupId: filter.groupId } : {}),
      ...(filter.assigneeId ? { assigneeId: filter.assigneeId } : {}),
      ...(ref?.kind === "request"
        ? { number: ref.number }
        : filter.q
          ? { item: { OR: [{ code: { contains: filter.q, mode: "insensitive" } }, { name: { path: ["ar"], string_contains: filter.q } }, { name: { path: ["en"], string_contains: filter.q } }] } }
          : {}),
    };
    const [rows, total] = await Promise.all([
      tx.serviceRequest.findMany({ where, include: { item: { select: { name: true } } }, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
      tx.serviceRequest.count({ where }),
    ]);
    const ids = rows.map((r) => r.id);
    const timers = ids.length ? await tx.slaTimer.findMany({ where: { recordType: "request", recordId: { in: ids } }, select: { recordId: true, breached: true, atRisk: true, stoppedAt: true } }) : [];
    const { people, groups } = await namesFor(tx, rows.flatMap((r) => [r.requesterId, r.assigneeId]), rows.map((r) => r.groupId));
    return {
      total,
      items: rows.map((r) => {
        const own = timers.filter((t) => t.recordId === r.id);
        return {
          id: r.id,
          ref: itsmRef("request", r.number),
          itemName: r.item.name as LocalizedText,
          status: r.status as RequestStatus,
          requesterName: people.get(r.requesterId) ?? null,
          groupName: r.groupId ? (groups.get(r.groupId)?.name ?? null) : null,
          assigneeName: r.assigneeId ? (people.get(r.assigneeId) ?? null) : null,
          createdAt: r.createdAt.toISOString(),
          slaBreached: own.some((t) => t.breached),
          slaAtRisk: own.some((t) => t.atRisk && !t.stoppedAt && !t.breached),
        };
      }),
    };
  });
}

export interface RequestDetail {
  id: string;
  ref: string;
  item: CatalogItemView;
  status: RequestStatus;
  answers: CatalogAnswers;
  requesterId: string;
  requesterName: string | null;
  forId: string | null;
  forName: string | null;
  groupId: string | null;
  groupName: LocalizedText | null;
  assigneeId: string | null;
  assigneeName: string | null;
  fulfilmentNotes: string | null;
  createdAt: string;
  fulfilledAt: string | null;
  closedAt: string | null;
  next: RequestStatus[];
  approval: ApprovalRequestView | null;
  sla: SlaClockView[];
  activity: ActivityView[];
  tags: ControlTagView[];
  can: { manage: boolean; cancel: boolean; comment: boolean };
}

export async function getRequest(ctx: RequestContext, id: string, now: Date = new Date()): Promise<RequestDetail> {
  requirePermission(ctx, "itsm.request:submit");
  return withContext(ctx, async (tx) => {
    const row = await tx.serviceRequest.findUnique({ where: { id }, include: { item: true } });
    if (!row || !canRead(ctx, row)) throw new NotFoundError("Service request");
    const manage = hasPermission(ctx, "itsm.request:manage");
    const { people, groups } = await namesFor(tx, [row.requesterId, row.forId, row.assigneeId], [row.groupId, row.item.fulfilmentGroupId]);
    const [approval, sla, activity, tags] = await Promise.all([
      latestRequestFor(tx, ctx, "service_request", id),
      slaClocks(tx, "request", id, now),
      activityOf(tx, "request", id),
      manage ? tagsOf(tx, "request", id) : Promise.resolve([]),
    ]);
    const status = row.status as RequestStatus;
    const own = row.requesterId === ctx.membershipId;
    return {
      id: row.id,
      ref: itsmRef("request", row.number),
      item: itemView(row.item, groups),
      status,
      answers: row.answers as CatalogAnswers,
      requesterId: row.requesterId,
      requesterName: people.get(row.requesterId) ?? null,
      forId: row.forId,
      forName: row.forId ? (people.get(row.forId) ?? null) : null,
      groupId: row.groupId,
      groupName: row.groupId ? (groups.get(row.groupId)?.name ?? null) : null,
      assigneeId: row.assigneeId,
      assigneeName: row.assigneeId ? (people.get(row.assigneeId) ?? null) : null,
      fulfilmentNotes: row.fulfilmentNotes,
      createdAt: row.createdAt.toISOString(),
      fulfilledAt: row.fulfilledAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      next: manage ? nextRequestStatuses(status) : [],
      approval,
      sla,
      activity: manage ? activity : activity.filter((a) => a.kind !== "work_note"),
      tags,
      can: { manage, cancel: (manage || own) && nextRequestStatuses(status).includes("cancelled"), comment: true },
    };
  });
}

/** Closes fulfilled requests the requester hasn't reopened after the tenant's grace period. */
export async function sweepRequests(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const settings = await tenantSettings(tx, tenantId);
      const cutoff = new Date(now.getTime() - settings.itsm.autoCloseResolvedDays * 86_400_000);
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.service_request WHERE status = 'fulfilled' AND fulfilled_at <= ${cutoff}
         LIMIT 200 FOR UPDATE SKIP LOCKED`;
      for (const { id } of due) {
        await tx.serviceRequest.update({ where: { id }, data: { status: "closed", closedAt: now } });
        await logActivity(tx, tenantId, { recordType: "request", recordId: id, kind: "status", data: { from: "fulfilled", to: "closed", auto: true }, at: now });
      }
      return due.length;
    },
    { timeoutMs: 60_000 },
  );
}

