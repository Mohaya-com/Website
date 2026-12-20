import type { Prisma, Tx } from "@murshid/db";
import {
  approvalState,
  eligibleForStep,
  lt,
  newId,
  parseSteps,
  type ApprovalStep,
  type LocalizedText,
  type Permission,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { AppError, ConflictError, NotFoundError, ValidationError } from "../errors";
import { enforceSod } from "../sod";

/**
 * Generic approval engine (PLAN 2.7). A flow is an ordered list of steps per subject type; a
 * request snapshots the flow's steps when it is made, so editing a flow never changes requests
 * already in progress. Decisions are append-only. The subject's module applies the outcome in
 * the same transaction (see planning/decideRoadmap), so this module imports no subject module.
 */

/** The viewer may not decide on this request (wrong step, wrong role, or not a tenant member). */
export class NotApproverError extends AppError {
  constructor(message: string) {
    super("not_approver", 403, message, {
      localized: lt("لست من المعتمدين لهذه الخطوة.", "You are not an approver for this step."),
    });
  }
}

export const APPROVAL_SUBJECT_TYPES = ["roadmap", "service_request", "document", "inspection", "regulatory_update"] as const;
export type ApprovalSubjectType = (typeof APPROVAL_SUBJECT_TYPES)[number];

/** Who may read a request about a subject, besides its requester and its approvers. */
const SUBJECT_READ_PERMISSION: Record<ApprovalSubjectType, Permission> = {
  roadmap: "roadmap:read",
  service_request: "itsm.request:manage",
  document: "template:read",
  inspection: "report:read",
  regulatory_update: "report:read",
};

const DEFAULT_FLOWS: Record<ApprovalSubjectType, { name: LocalizedText; steps: unknown[] }> = {
  roadmap: {
    name: lt("اعتماد خارطة الطريق", "Roadmap approval"),
    steps: [
      {
        key: "consultant_review",
        name: lt("مراجعة المستشار", "Consultant review"),
        roleKeys: ["external_consultant"],
        permission: "roadmap:manage",
      },
      {
        key: "cio_approval",
        name: lt("اعتماد مدير تقنية المعلومات", "CIO approval"),
        roleKeys: ["cio"],
        permission: "roadmap:approve",
      },
    ],
  },
  // Catalog items carry their own steps; this flow is used for items that ask for approval
  // without naming steps, and lets the tenant switch request approvals off.
  service_request: {
    name: lt("اعتماد طلب الخدمة", "Service request approval"),
    steps: [{ key: "it_manager", name: lt("اعتماد مدير تقنية المعلومات", "IT manager approval"), roleKeys: ["cio"] }],
  },
  // Phase 5. A document is approved by anyone who holds document:approve (CIO, CRO/CCO by default).
  document: {
    name: lt("اعتماد وثيقة", "Document approval"),
    steps: [{ key: "document_approval", name: lt("اعتماد الوثيقة", "Document approval"), permission: "document:approve" }],
  },
  // Gaps from a mock inspection become tasks only after leadership agrees.
  inspection: {
    name: lt("تحويل فجوات التفتيش إلى مهام", "Inspection gaps to tasks"),
    steps: [
      { key: "leadership", name: lt("موافقة القيادة", "Leadership approval"), roleKeys: ["cio", "cro_cco"] },
    ],
  },
  regulatory_update: {
    name: lt("اعتماد الأثر التنظيمي", "Regulatory impact approval"),
    steps: [
      {
        key: "compliance_approval",
        name: lt("اعتماد رئيس الالتزام", "Chief Compliance Officer approval"),
        roleKeys: ["cro_cco"],
        permission: "regulatory:approve",
      },
    ],
  },
};

/** The tenant's active flow for a subject type, created from the default on first use. */
export async function ensureFlow(tx: Tx, ctx: RequestContext, subjectType: ApprovalSubjectType) {
  const existing = await tx.approvalFlow.findUnique({
    where: { tenantId_subjectType: { tenantId: ctx.tenantId, subjectType } },
  });
  if (existing) return existing;
  const def = DEFAULT_FLOWS[subjectType];
  return tx.approvalFlow.create({
    data: {
      id: newId(),
      tenantId: ctx.tenantId,
      subjectType,
      name: def.name,
      steps: parseSteps(def.steps),
    },
  });
}

export interface CreateApprovalInput {
  subjectType: ApprovalSubjectType;
  subjectId: string;
  title: LocalizedText;
  /** Steps for this request only (e.g. a catalog item's); the flow's steps otherwise. */
  steps?: unknown[] | null;
}

/**
 * Opens a request inside the caller's transaction. A pending request for the same subject is
 * cancelled first: a resubmission replaces it.
 */
export async function createApprovalRequest(tx: Tx, ctx: RequestContext, input: CreateApprovalInput) {
  if (!ctx.membershipId) throw new NotApproverError("Only tenant members can request approval");
  const flow = await ensureFlow(tx, ctx, input.subjectType);
  if (!flow.isActive) throw new ConflictError("The approval flow for this item is switched off");
  await tx.approvalRequest.updateMany({
    where: { subjectType: input.subjectType, subjectId: input.subjectId, status: "pending" },
    data: { status: "cancelled", decidedAt: new Date() },
  });
  return tx.approvalRequest.create({
    data: {
      id: newId(),
      tenantId: ctx.tenantId,
      flowId: flow.id,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      title: input.title,
      steps: parseSteps(input.steps?.length ? input.steps : flow.steps),
      requestedById: ctx.membershipId,
    },
  });
}

/** Cancels any pending request for a subject (e.g. the subject was withdrawn or deleted). */
export async function cancelApprovalRequests(tx: Tx, subjectType: ApprovalSubjectType, subjectId: string): Promise<number> {
  const { count } = await tx.approvalRequest.updateMany({
    where: { subjectType, subjectId, status: "pending" },
    data: { status: "cancelled", decidedAt: new Date() },
  });
  return count;
}

export const DecisionSchema = z
  .object({
    verdict: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(2000).default(""),
    overrideReason: z.string().trim().max(2000).nullable().default(null),
  })
  .refine((d) => d.verdict === "approve" || d.reason.length > 0, {
    message: "A reason is required to reject",
    path: ["reason"],
  });
export type DecisionInput = z.input<typeof DecisionSchema>;

export interface DecisionOutcome {
  requestId: string;
  subjectType: ApprovalSubjectType;
  subjectId: string;
  status: "pending" | "approved" | "rejected";
  currentStep: number;
  /** True when this decision completed or rejected the whole request. */
  final: boolean;
}

/**
 * Records one person's decision on the request's current step, inside the caller's
 * transaction, and advances the request. Rules: the approver must be eligible for the step; the
 * requester can never decide (not overridable); one person deciding two steps needs an override
 * reason unless the tenant relaxed that rule.
 */
export async function recordDecision(
  tx: Tx,
  ctx: RequestContext,
  requestId: string,
  raw: DecisionInput,
): Promise<DecisionOutcome> {
  const input = DecisionSchema.parse(raw);
  if (!ctx.membershipId) throw new NotApproverError("Only tenant members can decide on approvals");
  // Lock the request so two approvers deciding at once advance it in order.
  await tx.$executeRaw`SELECT 1 FROM app.approval_request WHERE id = ${requestId}::uuid FOR UPDATE`;
  const request = await tx.approvalRequest.findUnique({ where: { id: requestId }, include: { decisions: true } });
  if (!request) throw new NotFoundError("Approval request");
  if (request.status !== "pending") throw new ConflictError(`This request is already ${request.status}`);

  const steps = parseSteps(request.steps);
  const stepIndex = request.currentStep;
  const step = steps[stepIndex];
  if (!step) throw new ConflictError("This request has no step to decide");
  if (!eligibleForStep(step, ctx.subject)) throw new NotApproverError("You are not an approver for this step");
  if (request.decisions.some((d) => d.stepIndex === stepIndex && d.approverId === ctx.membershipId)) {
    throw new ConflictError("You have already decided on this step");
  }

  await enforceSod(tx, ctx, {
    rule: "approval_requester_approver",
    conflictingIds: [request.requestedById],
    entityType: "approval_request",
    entityId: request.id,
  });
  const { overridden } = await enforceSod(tx, ctx, {
    rule: "approval_repeat_approver",
    conflictingIds: request.decisions.filter((d) => d.stepIndex !== stepIndex).map((d) => d.approverId),
    entityType: "approval_request",
    entityId: request.id,
    overrideReason: input.overrideReason,
  });

  await tx.approvalDecision.create({
    data: {
      id: newId(),
      tenantId: ctx.tenantId,
      requestId: request.id,
      stepIndex,
      approverId: ctx.membershipId,
      verdict: input.verdict,
      reason: input.reason || null,
      sodOverrideReason: overridden ? input.overrideReason : null,
    },
  });

  const state = approvalState(steps, [
    ...request.decisions.map((d) => ({ stepIndex: d.stepIndex, approverId: d.approverId, verdict: d.verdict })),
    { stepIndex, approverId: ctx.membershipId, verdict: input.verdict },
  ]);
  const final = state.status !== "pending";
  await tx.approvalRequest.update({
    where: { id: request.id },
    data: { status: state.status, currentStep: state.currentStep, decidedAt: final ? new Date() : null },
  });
  return {
    requestId: request.id,
    subjectType: request.subjectType as ApprovalSubjectType,
    subjectId: request.subjectId,
    status: state.status,
    currentStep: state.currentStep,
    final,
  };
}

export interface ApprovalStepView {
  index: number;
  key: string;
  name: LocalizedText;
  state: "done" | "current" | "waiting" | "rejected";
}

export interface ApprovalDecisionView {
  stepIndex: number;
  approverId: string;
  approverName: string;
  verdict: "approve" | "reject";
  reason: string | null;
  sodOverrideReason: string | null;
  createdAt: Date;
}

export interface ApprovalRequestView {
  id: string;
  subjectType: ApprovalSubjectType;
  subjectId: string;
  title: LocalizedText;
  status: "pending" | "approved" | "rejected" | "cancelled";
  currentStep: number;
  requestedById: string;
  requestedByName: string;
  createdAt: Date;
  decidedAt: Date | null;
  steps: ApprovalStepView[];
  decisions: ApprovalDecisionView[];
  /** Whether the viewer may decide on the current step now. */
  canDecide: boolean;
  /** The viewer decided an earlier step, so deciding now needs an override (if allowed at all). */
  repeatApprover: boolean;
}

type RequestRow = Awaited<ReturnType<typeof loadRequests>>[number];

function loadRequests(tx: Tx, where: Prisma.ApprovalRequestWhereInput) {
  return tx.approvalRequest.findMany({
    where,
    include: { decisions: { orderBy: { createdAt: "asc" } } },
    orderBy: { createdAt: "desc" },
  });
}

function stepViews(steps: ApprovalStep[], row: RequestRow): ApprovalStepView[] {
  return steps.map((s, index) => {
    let state: ApprovalStepView["state"] = "waiting";
    if (row.status === "approved" || index < row.currentStep) state = "done";
    else if (index === row.currentStep) {
      state = row.status === "rejected" ? "rejected" : row.status === "pending" ? "current" : "waiting";
    }
    return { index, key: s.key, name: s.name, state };
  });
}

function viewerCanDecide(ctx: RequestContext, steps: ApprovalStep[], row: RequestRow): boolean {
  if (row.status !== "pending" || !ctx.membershipId) return false;
  if (row.requestedById === ctx.membershipId) return false;
  const step = steps[row.currentStep];
  if (!step || !eligibleForStep(step, ctx.subject)) return false;
  return !row.decisions.some((d) => d.stepIndex === row.currentStep && d.approverId === ctx.membershipId);
}

function toView(ctx: RequestContext, row: RequestRow, names: Map<string, string>): ApprovalRequestView {
  const steps = parseSteps(row.steps);
  return {
    id: row.id,
    subjectType: row.subjectType as ApprovalSubjectType,
    subjectId: row.subjectId,
    title: row.title as LocalizedText,
    status: row.status,
    currentStep: row.currentStep,
    requestedById: row.requestedById,
    requestedByName: names.get(row.requestedById) ?? "",
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    steps: stepViews(steps, row),
    decisions: row.decisions.map((d) => ({
      stepIndex: d.stepIndex,
      approverId: d.approverId,
      approverName: names.get(d.approverId) ?? "",
      verdict: d.verdict,
      reason: d.reason,
      sodOverrideReason: d.sodOverrideReason,
      createdAt: d.createdAt,
    })),
    canDecide: viewerCanDecide(ctx, steps, row),
    repeatApprover: row.decisions.some((d) => d.stepIndex !== row.currentStep && d.approverId === ctx.membershipId),
  };
}

async function viewsOf(tx: Tx, ctx: RequestContext, rows: RequestRow[]): Promise<ApprovalRequestView[]> {
  const names = await membershipNames(
    tx,
    rows.flatMap((r) => [r.requestedById, ...r.decisions.map((d) => d.approverId)]),
  );
  return rows.map((r) => toView(ctx, r, names));
}

function canRead(ctx: RequestContext, row: RequestRow): boolean {
  if (row.requestedById === ctx.membershipId) return true;
  if (row.decisions.some((d) => d.approverId === ctx.membershipId)) return true;
  const permission = SUBJECT_READ_PERMISSION[row.subjectType as ApprovalSubjectType];
  if (permission && hasPermission(ctx, permission)) return true;
  return parseSteps(row.steps).some((s) => eligibleForStep(s, ctx.subject));
}

/** Requests waiting on the viewer: pending, at a step they may decide, not requested by them. */
export async function approvalInbox(ctx: RequestContext): Promise<ApprovalRequestView[]> {
  return withContext(ctx, async (tx) => {
    const rows = await loadRequests(tx, { status: "pending" });
    const mine = rows.filter((r) => viewerCanDecide(ctx, parseSteps(r.steps), r));
    return viewsOf(tx, ctx, mine);
  });
}

/** Requests the viewer made or decided, most recent first. */
export async function approvalHistory(ctx: RequestContext, limit = 50): Promise<ApprovalRequestView[]> {
  if (!ctx.membershipId) return [];
  const me = ctx.membershipId;
  return withContext(ctx, async (tx) => {
    const rows = await loadRequests(tx, { OR: [{ requestedById: me }, { decisions: { some: { approverId: me } } }] });
    return viewsOf(tx, ctx, rows.slice(0, limit));
  });
}

export async function getApprovalRequest(ctx: RequestContext, id: string): Promise<ApprovalRequestView> {
  return withContext(ctx, async (tx) => {
    const [row] = await loadRequests(tx, { id });
    if (!row || !canRead(ctx, row)) throw new NotFoundError("Approval request");
    const [view] = await viewsOf(tx, ctx, [row]);
    return view!;
  });
}

/** The latest request for a subject, if any (for showing status on the subject's own page). */
export async function latestRequestFor(
  tx: Tx,
  ctx: RequestContext,
  subjectType: ApprovalSubjectType,
  subjectId: string,
): Promise<ApprovalRequestView | null> {
  const [row] = await loadRequests(tx, { subjectType, subjectId, status: { not: "cancelled" } });
  if (!row) return null;
  const [view] = await viewsOf(tx, ctx, [row]);
  return view ?? null;
}

/** Count for the navigation badge. */
export async function approvalInboxCount(ctx: RequestContext): Promise<number> {
  return (await approvalInbox(ctx)).length;
}

export const FlowStepsInputSchema = z.object({ steps: z.unknown() });

/** Replaces a flow's steps (settings:manage). Requests already open keep their own copy. */
export async function updateFlowSteps(
  ctx: RequestContext,
  subjectType: ApprovalSubjectType,
  rawSteps: unknown,
): Promise<ApprovalStep[]> {
  requirePermission(ctx, "settings:manage");
  let steps: ApprovalStep[];
  try {
    steps = parseSteps(rawSteps);
  } catch (error) {
    throw new ValidationError("The approval steps are not valid", error instanceof z.ZodError ? error.issues : undefined);
  }
  await withContext(
    ctx,
    async (tx) => {
      const flow = await ensureFlow(tx, ctx, subjectType);
      await tx.approvalFlow.update({ where: { id: flow.id }, data: { steps } });
    },
    { reason: "Approval flow changed" },
  );
  return steps;
}
