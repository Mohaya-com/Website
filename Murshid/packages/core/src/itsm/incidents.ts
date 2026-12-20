import { Prisma, withTenant, type Tx } from "@murshid/db";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CHANNELS,
  INCIDENT_RESPONDED,
  INCIDENT_STATUSES,
  incidentTransition,
  itsmRef,
  newId,
  nextIncidentStatuses,
  OPEN_INCIDENT_STATUSES,
  parseItsmRef,
  PirSchema,
  priorityFor,
  RESOLUTION_CODES,
  type IncidentStatus,
  type Pir,
  type RecordFacts,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { nextNumbers } from "../tasks";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import { problemFacts } from "./problems";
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
  systemContext,
  tenantSettings,
  type ActivityView,
} from "./common";
import { retargetSla, slaClocks, startSla, syncSla, type SlaClockView } from "./sla";

/**
 * Incidents (PLAN 4.2, docs/ARCHITECTURE.md §14). Priority comes from the tenant's impact ×
 * urgency matrix; response and resolution clocks follow every status change; a major incident
 * is declared, coordinated with stakeholder updates, and closed only with a post-incident report.
 */

type IncidentRow = Prisma.IncidentGetPayload<object>;

export function incidentFacts(i: Pick<IncidentRow, "priority" | "category" | "major" | "status" | "channel">): RecordFacts {
  return { priority: i.priority, category: i.category, major: i.major, status: i.status, channel: i.channel };
}

const IncidentInputSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: OptionalTextSchema,
  category: z.enum(INCIDENT_CATEGORIES),
  subcategory: z.string().trim().max(100).nullable().default(null),
  impact: z.coerce.number().int().min(1).max(3),
  urgency: z.coerce.number().int().min(1).max(3),
  channel: z.enum(INCIDENT_CHANNELS).default("portal"),
  callerId: z.uuid().nullable().default(null),
  serviceId: z.uuid().nullable().default(null),
  ciIds: z.array(z.uuid()).max(20).default([]),
  groupId: z.uuid().nullable().default(null),
  assigneeId: z.uuid().nullable().default(null),
});
export type IncidentInput = z.input<typeof IncidentInputSchema>;

/** What a reporter without service-desk rights may fill in from the portal. */
const ReportSchema = z.object({
  title: z.string().trim().min(3).max(300),
  description: z.string().trim().min(1).max(8000),
  category: z.enum(INCIDENT_CATEGORIES).default("service"),
  urgency: z.coerce.number().int().min(1).max(3).default(3),
  serviceId: z.uuid().nullable().default(null),
});
export type ReportInput = z.input<typeof ReportSchema>;

/**
 * Locks an incident for an update. Incidents imported from an external tool are read-only here
 * (the tool stays the system of record); only Murshid-side analysis (PIR, problem links) may
 * touch them, with `allowImported`.
 */
async function lockIncident(tx: Tx, id: string, allowImported = false): Promise<IncidentRow> {
  await tx.$queryRaw`SELECT id FROM app.incident WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.incident.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Incident");
  if (!allowImported) {
    const ref = await tx.externalRecordRef.findUnique({ where: { recordType_recordId: { recordType: "incident", recordId: id } }, select: { source: true } });
    if (ref) throw new ConflictError(`This incident is managed in ${ref.source}; change it there`);
  }
  return row;
}

/** Service desk and resolvers see every incident; anyone else only the ones they reported. */
function canRead(ctx: RequestContext, incident: Pick<IncidentRow, "callerId" | "createdById">): boolean {
  return (
    hasPermission(ctx, "itsm.incident:read") ||
    (!!ctx.membershipId && (incident.callerId === ctx.membershipId || incident.createdById === ctx.membershipId))
  );
}

async function checkService(tx: Tx, serviceId: string | null): Promise<void> {
  if (!serviceId) return;
  const ci = await tx.configurationItem.findUnique({ where: { id: serviceId }, select: { ciClass: true } });
  if (!ci || ci.ciClass !== "business_service") throw new ValidationError("Choose a business service", { field: "serviceId" });
}

async function checkCis(tx: Tx, ciIds: readonly string[]): Promise<void> {
  if (!ciIds.length) return;
  const n = await tx.configurationItem.count({ where: { id: { in: [...ciIds] } } });
  if (n !== new Set(ciIds).size) throw new ValidationError("Unknown configuration item", { field: "ciIds" });
}

function payload(i: Pick<IncidentRow, "id" | "number" | "title" | "priority">, extra: Record<string, unknown> = {}) {
  return { link: `/itsm/incidents/${i.id}`, recordRef: itsmRef("incident", i.number), recordTitle: i.title, priority: i.priority, ...extra };
}

async function notifyAssignment(tx: Tx, ctx: RequestContext, i: IncidentRow): Promise<void> {
  const recipients = i.assigneeId ? [i.assigneeId] : await groupMemberIds(tx, i.groupId, "lead");
  await notify(tx, ctx.tenantId, {
    type: "itsm.incident_assigned",
    recipientIds: recipients,
    actorId: ctx.membershipId,
    dedupeKey: `incident:${i.id}:assigned:${i.assigneeId ?? i.groupId}:${Date.now()}`,
    payload: payload(i, { actorName: await actorName(tx, ctx) }),
  });
}

/** Creates an incident (service desk). The reporter defaults to the person logging it. */
export async function createIncident(ctx: RequestContext, raw: IncidentInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.incident:manage");
  const input = IncidentInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await Promise.all([
      requireMember(tx, input.callerId, "callerId"),
      requireMember(tx, input.assigneeId, "assigneeId"),
      requireGroup(tx, input.groupId, "groupId"),
      checkService(tx, input.serviceId),
      checkCis(tx, input.ciIds),
    ]);
    if (input.assigneeId && input.groupId && !(await isGroupMember(tx, input.groupId, input.assigneeId)))
      throw new ValidationError("The assignee is not in the assignment group", { field: "assigneeId" });
    return insertIncident(tx, ctx, { ...input, callerId: input.callerId ?? ctx.membershipId }, at);
  });
}

/** Reports an incident from the self-service portal: low impact, no assignment, the reporter is the caller. */
export async function reportIncident(ctx: RequestContext, raw: ReportInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.request:submit");
  if (!ctx.membershipId) throw new ForbiddenError("itsm.request:submit");
  const input = ReportSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await checkService(tx, input.serviceId);
    const groupId = await groupIdByCode(tx, "AG-SD-L1");
    return insertIncident(
      tx,
      ctx,
      {
        title: input.title,
        description: input.description,
        category: input.category,
        subcategory: null,
        impact: 3,
        urgency: input.urgency,
        channel: "portal",
        callerId: ctx.membershipId,
        serviceId: input.serviceId,
        ciIds: [],
        groupId,
        assigneeId: null,
      },
      at,
    );
  });
}

async function insertIncident(
  tx: Tx,
  ctx: RequestContext,
  input: z.output<typeof IncidentInputSchema>,
  at: Date,
): Promise<{ id: string; number: number }> {
  const priority = priorityFor(input.impact, input.urgency, ctx.settings.itsm.priorityMatrix);
  const number = await nextNumbers(tx, ctx.tenantId, "incident");
  const status: IncidentStatus = input.assigneeId || input.groupId ? "assigned" : "new";
  const row = await tx.incident.create({
    data: {
      id: newId(),
      tenantId: ctx.tenantId,
      number,
      title: input.title,
      description: input.description,
      category: input.category,
      subcategory: input.subcategory,
      impact: input.impact,
      urgency: input.urgency,
      priority,
      status,
      channel: input.channel,
      callerId: input.callerId,
      groupId: input.groupId,
      assigneeId: input.assigneeId,
      serviceId: input.serviceId,
      openedAt: at,
      createdById: ctx.membershipId,
      createdAt: at,
    },
  });
  if (input.ciIds.length)
    await tx.incidentCi.createMany({ data: [...new Set(input.ciIds)].map((ciId) => ({ tenantId: ctx.tenantId, incidentId: row.id, ciId })) });
  await startSla(tx, ctx.tenantId, { recordType: "incident", recordId: row.id, priority, serviceId: input.serviceId, status }, at);
  await logActivity(tx, ctx.tenantId, { recordType: "incident", recordId: row.id, kind: "status", data: { to: status }, authorId: ctx.membershipId, at });
  await tagByRules(tx, ctx.tenantId, "incident", row.id, incidentFacts(row));
  if (row.assigneeId || row.groupId) await notifyAssignment(tx, ctx, row);
  return { id: row.id, number };
}

const UpdateSchema = z.object({
  title: z.string().trim().min(3).max(300).optional(),
  description: z.string().trim().max(8000).nullable().optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  subcategory: z.string().trim().max(100).nullable().optional(),
  impact: z.coerce.number().int().min(1).max(3).optional(),
  urgency: z.coerce.number().int().min(1).max(3).optional(),
  serviceId: z.uuid().nullable().optional(),
  ciIds: z.array(z.uuid()).max(20).optional(),
  causedByChangeId: z.uuid().nullable().optional(),
});
export type IncidentUpdate = z.input<typeof UpdateSchema>;

/** Edits an open incident. A new impact or urgency recomputes the priority and re-targets the SLA. */
export async function updateIncident(ctx: RequestContext, id: string, raw: IncidentUpdate, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.incident:manage");
  const input = UpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockIncident(tx, id);
    if (!OPEN_INCIDENT_STATUSES.includes(before.status as IncidentStatus) && before.status !== "resolved")
      throw new ConflictError("A closed incident can't be edited");
    if (input.serviceId !== undefined) await checkService(tx, input.serviceId);
    if (input.ciIds) await checkCis(tx, input.ciIds);
    if (input.causedByChangeId) {
      const change = await tx.changeRequest.findUnique({ where: { id: input.causedByChangeId }, select: { id: true } });
      if (!change) throw new ValidationError("Unknown change", { field: "causedByChangeId" });
    }
    const impact = input.impact ?? before.impact;
    const urgency = input.urgency ?? before.urgency;
    const priority = before.major ? 1 : priorityFor(impact, urgency, ctx.settings.itsm.priorityMatrix);
    const { ciIds, ...fields } = input;
    const row = await tx.incident.update({ where: { id }, data: { ...fields, impact, urgency, priority } });
    if (ciIds) {
      await tx.incidentCi.deleteMany({ where: { incidentId: id } });
      if (ciIds.length) await tx.incidentCi.createMany({ data: [...new Set(ciIds)].map((ciId) => ({ tenantId: ctx.tenantId, incidentId: id, ciId })) });
    }
    if (priority !== before.priority || row.serviceId !== before.serviceId) {
      await retargetSla(tx, ctx.tenantId, { recordType: "incident", recordId: id, priority, serviceId: row.serviceId, status: row.status }, at);
      await logActivity(tx, ctx.tenantId, {
        recordType: "incident",
        recordId: id,
        kind: "update",
        data: { field: "priority", from: before.priority, to: priority },
        authorId: ctx.membershipId,
        at,
      });
    }
    await tagByRules(tx, ctx.tenantId, "incident", id, incidentFacts(row));
  });
}

const AssignSchema = z.object({ groupId: z.uuid().nullable(), assigneeId: z.uuid().nullable() });

/** Routes an incident to a group and, optionally, a person in it. */
export async function assignIncident(ctx: RequestContext, id: string, raw: z.input<typeof AssignSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.incident:manage");
  const input = AssignSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const before = await lockIncident(tx, id);
    if (!OPEN_INCIDENT_STATUSES.includes(before.status as IncidentStatus)) throw new ConflictError("Only an open incident can be assigned");
    await Promise.all([requireGroup(tx, input.groupId, "groupId"), requireMember(tx, input.assigneeId, "assigneeId")]);
    if (input.assigneeId && input.groupId && !(await isGroupMember(tx, input.groupId, input.assigneeId)))
      throw new ValidationError("The assignee is not in the assignment group", { field: "assigneeId" });
    if (before.groupId === input.groupId && before.assigneeId === input.assigneeId) return;
    const status: IncidentStatus = before.status === "new" && (input.groupId || input.assigneeId) ? "assigned" : (before.status as IncidentStatus);
    const row = await tx.incident.update({ where: { id }, data: { groupId: input.groupId, assigneeId: input.assigneeId, status } });
    await logActivity(tx, ctx.tenantId, {
      recordType: "incident",
      recordId: id,
      kind: "assignment",
      data: { groupId: input.groupId, assigneeId: input.assigneeId, fromGroupId: before.groupId, fromAssigneeId: before.assigneeId },
      authorId: ctx.membershipId,
      at,
    });
    if (status !== before.status) await syncSla(tx, "incident", id, { status }, at);
    await notifyAssignment(tx, ctx, row);
  });
}

const MoveSchema = z.object({
  to: z.enum(INCIDENT_STATUSES),
  reason: z.string().trim().max(2000).optional(),
  resolutionCode: z.enum(RESOLUTION_CODES).optional(),
  resolutionNotes: z.string().trim().max(4000).optional(),
});
export type IncidentMove = z.input<typeof MoveSchema>;

/** Moves an incident through its state machine; clocks, timestamps and notifications follow. */
export async function moveIncident(ctx: RequestContext, id: string, raw: IncidentMove, at: Date = new Date()): Promise<IncidentStatus> {
  const input = MoveSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const before = await lockIncident(tx, id);
    const from = before.status as IncidentStatus;
    const isCaller = !!ctx.membershipId && before.callerId === ctx.membershipId;
    // A caller may reopen their own resolved incident from the portal; everything else is the service desk's.
    const callerReopen = isCaller && from === "resolved" && input.to === "in_progress";
    if (!callerReopen) requirePermission(ctx, "itsm.incident:manage");
    const rule = incidentTransition(from, input.to);
    if (!rule) throw new ConflictError(`An incident can't move from ${from} to ${input.to}`);
    if (rule.reason && !ReasonSchema.safeParse(input.reason ?? "").success)
      throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
    if (rule.resolution && (!input.resolutionCode || !input.resolutionNotes))
      throw new ValidationError("Give a resolution code and notes", { field: input.resolutionCode ? "resolutionNotes" : "resolutionCode" });
    if (rule.pirIfMajor && before.major && !before.pirCompletedAt)
      throw new ConflictError("A major incident is closed only after its post-incident report");

    let assigneeId = before.assigneeId;
    if (rule.assignee && !assigneeId) {
      // Starting work on an unassigned incident: the person starting it takes it.
      if (!ctx.membershipId) throw new ValidationError("Assign the incident first", { field: "assigneeId" });
      assigneeId = ctx.membershipId;
    }
    if (input.to === "assigned" && !before.groupId && !assigneeId) throw new ValidationError("Assign the incident first", { field: "groupId" });

    const responded = INCIDENT_RESPONDED.includes(input.to) && !before.respondedAt;
    const resolved = input.to === "resolved";
    const reopened = from === "resolved" && input.to === "in_progress";
    const row = await tx.incident.update({
      where: { id },
      data: {
        status: input.to,
        assigneeId,
        ...(responded ? { respondedAt: at } : {}),
        ...(input.to === "on_hold" ? { onHoldReason: input.reason } : {}),
        ...(resolved ? { resolvedAt: at, resolutionCode: input.resolutionCode, resolutionNotes: input.resolutionNotes } : {}),
        ...(reopened ? { resolvedAt: null, resolutionCode: null, resolutionNotes: null } : {}),
        ...(input.to === "closed" ? { closedAt: at } : {}),
      },
    });
    await syncSla(tx, "incident", id, { status: input.to, responded: responded || resolved, resolved, reopened, cancelled: input.to === "cancelled" }, at);
    await logActivity(tx, ctx.tenantId, {
      recordType: "incident",
      recordId: id,
      kind: "status",
      body: input.reason ?? input.resolutionNotes ?? null,
      data: { from, to: input.to, ...(input.resolutionCode ? { resolutionCode: input.resolutionCode } : {}) },
      authorId: ctx.membershipId,
      at,
    });
    await tagByRules(tx, ctx.tenantId, "incident", id, incidentFacts(row));
    if (resolved && row.callerId)
      await notify(tx, ctx.tenantId, {
        type: "itsm.incident_resolved",
        recipientIds: [row.callerId],
        actorId: ctx.membershipId,
        dedupeKey: `incident:${id}:resolved:${at.getTime()}`,
        payload: payload(row),
      });
    if (assigneeId !== before.assigneeId) await notifyAssignment(tx, ctx, row);
    return input.to;
  });
}

const CommentSchema = z.object({ body: z.string().trim().min(1).max(8000), internal: z.boolean().default(false) });

/** Adds a comment (seen by the caller) or a work note (service desk only). */
export async function commentOnIncident(ctx: RequestContext, id: string, raw: z.input<typeof CommentSchema>): Promise<void> {
  const input = CommentSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const row = await tx.incident.findUnique({ where: { id } });
    if (!row || !canRead(ctx, row)) throw new NotFoundError("Incident");
    const desk = hasPermission(ctx, "itsm.incident:manage");
    if (input.internal && !desk) throw new ForbiddenError("itsm.incident:manage");
    await logActivity(tx, ctx.tenantId, {
      recordType: "incident",
      recordId: id,
      kind: input.internal ? "work_note" : "comment",
      body: input.body,
      authorId: ctx.membershipId,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Major incidents

const DeclareSchema = z.object({ reason: ReasonSchema, managerId: z.uuid().nullable().default(null) });

/**
 * Declares a major incident: priority 1, a named incident manager, and the major-incident group,
 * the assignment group's leads and the CIO are notified at once.
 */
export async function declareMajorIncident(ctx: RequestContext, id: string, raw: z.input<typeof DeclareSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.incident:manage");
  const input = DeclareSchema.parse(raw);
  await withContext(
    ctx,
    async (tx) => {
      const before = await lockIncident(tx, id);
      if (before.major) throw new ConflictError("This incident is already a major incident");
      if (!OPEN_INCIDENT_STATUSES.includes(before.status as IncidentStatus)) throw new ConflictError("Only an open incident can be declared major");
      await requireMember(tx, input.managerId, "managerId");
      const managerId = input.managerId ?? ctx.membershipId;
      const row = await tx.incident.update({
        where: { id },
        data: { major: true, impact: 1, urgency: 1, priority: 1, majorDeclaredAt: at, majorDeclaredById: ctx.membershipId, majorManagerId: managerId },
      });
      await retargetSla(tx, ctx.tenantId, { recordType: "incident", recordId: id, priority: 1, serviceId: row.serviceId, status: row.status }, at);
      await logActivity(tx, ctx.tenantId, {
        recordType: "incident",
        recordId: id,
        kind: "major",
        body: input.reason,
        data: { event: "declared", managerId },
        authorId: ctx.membershipId,
        at,
      });
      await tagByRules(tx, ctx.tenantId, "incident", id, incidentFacts(row));
      const settings = await tenantSettings(tx, ctx.tenantId);
      const majorGroup = await groupIdByCode(tx, settings.itsm.majorIncidentGroup);
      const recipients = [
        managerId,
        row.assigneeId,
        ...(await groupMemberIds(tx, majorGroup)),
        ...(await groupMemberIds(tx, row.groupId, "lead")),
        ...(await roleHolders(tx, "cio")),
      ];
      await notify(tx, ctx.tenantId, {
        type: "itsm.major_incident",
        recipientIds: recipients,
        actorId: ctx.membershipId,
        dedupeKey: `incident:${id}:major`,
        payload: payload(row, { actorName: await actorName(tx, ctx), reason: input.reason }),
      });
    },
    { reason: "Major incident declared" },
  );
}

/** Posts a stakeholder update on a major incident (shown on its timeline). */
export async function postMajorUpdate(ctx: RequestContext, id: string, body: string): Promise<void> {
  requirePermission(ctx, "itsm.incident:manage");
  const text = z.string().trim().min(1).max(4000).parse(body);
  await withContext(ctx, async (tx) => {
    const row = await tx.incident.findUnique({ where: { id }, select: { major: true } });
    if (!row) throw new NotFoundError("Incident");
    if (!row.major) throw new ConflictError("Stakeholder updates are for major incidents");
    await logActivity(tx, ctx.tenantId, { recordType: "incident", recordId: id, kind: "update", body: text, authorId: ctx.membershipId });
  });
}

/**
 * Saves the post-incident report of a resolved major incident. With `openProblem`, a linked
 * problem is opened for the root cause unless the incident already has one.
 */
export async function savePostIncidentReport(
  ctx: RequestContext,
  id: string,
  raw: z.input<typeof PirSchema>,
  options: { openProblem?: boolean } = {},
  at: Date = new Date(),
): Promise<{ problemId: string | null }> {
  requirePermission(ctx, "itsm.incident:manage");
  const pir: Pir = PirSchema.parse(raw);
  return withContext(
    ctx,
    async (tx) => {
      const before = await lockIncident(tx, id, true);
      if (!before.major) throw new ConflictError("Post-incident reports are for major incidents");
      if (before.status !== "resolved" && before.status !== "closed") throw new ConflictError("Resolve the incident before writing its report");
      let problemId = before.problemId;
      if (options.openProblem && !problemId) {
        if (!hasPermission(ctx, "itsm.problem:manage") && !hasPermission(ctx, "itsm.incident:manage")) throw new ForbiddenError("itsm.problem:manage");
        const number = await nextNumbers(tx, ctx.tenantId, "problem");
        problemId = newId();
        await tx.problem.create({
          data: {
            id: problemId,
            tenantId: ctx.tenantId,
            number,
            title: before.title,
            description: pir.rootCause,
            priority: 1,
            serviceId: before.serviceId,
            groupId: before.groupId,
            createdById: ctx.membershipId,
            openedAt: at,
          },
        });
        await logActivity(tx, ctx.tenantId, {
          recordType: "problem",
          recordId: problemId,
          kind: "status",
          data: { to: "new", fromIncident: itsmRef("incident", before.number) },
          authorId: ctx.membershipId,
          at,
        });
        await tagByRules(tx, ctx.tenantId, "problem", problemId, problemFacts({ priority: 1, status: "new" }));
      }
      const row = await tx.incident.update({
        where: { id },
        data: { pir: pir as object, pirCompletedAt: at, pirById: ctx.membershipId, problemId },
      });
      await logActivity(tx, ctx.tenantId, { recordType: "incident", recordId: id, kind: "major", data: { event: "pir_completed" }, authorId: ctx.membershipId, at });
      await tagByRules(tx, ctx.tenantId, "incident", id, incidentFacts(row));
      return { problemId };
    },
    { reason: "Post-incident report saved" },
  );
}

/** Links an incident to a problem (or unlinks it with null). */
export async function linkIncidentToProblem(ctx: RequestContext, id: string, problemId: string | null): Promise<void> {
  requirePermission(ctx, "itsm.incident:manage");
  await withContext(ctx, async (tx) => {
    await lockIncident(tx, id, true);
    if (problemId) {
      const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { id: true } });
      if (!problem) throw new ValidationError("Unknown problem", { field: "problemId" });
    }
    await tx.incident.update({ where: { id }, data: { problemId } });
    await logActivity(tx, ctx.tenantId, { recordType: "incident", recordId: id, kind: "update", data: { field: "problem", to: problemId }, authorId: ctx.membershipId });
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface IncidentFilter {
  status?: "open" | "all" | IncidentStatus;
  priority?: number;
  groupId?: string;
  mine?: boolean;
  major?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface IncidentListItem {
  id: string;
  ref: string;
  title: string;
  category: string;
  priority: number;
  status: IncidentStatus;
  major: boolean;
  groupName: { ar: string; en: string } | null;
  assigneeName: string | null;
  openedAt: string;
  sla: { atRisk: boolean; breached: boolean; breachAt: string | null; paused: boolean } | null;
}

export async function listIncidents(ctx: RequestContext, filter: IncidentFilter = {}): Promise<{ items: IncidentListItem[]; total: number }> {
  const desk = hasPermission(ctx, "itsm.incident:read");
  if (!desk && !ctx.membershipId) throw new ForbiddenError("itsm.incident:read");
  const pageSize = Math.min(Math.max(filter.pageSize ?? 25, 1), 100);
  const page = Math.max(filter.page ?? 1, 1);
  return withContext(ctx, async (tx) => {
    const where: Prisma.IncidentWhereInput = {};
    if (!desk) where.OR = [{ callerId: ctx.membershipId }, { createdById: ctx.membershipId }];
    if (!filter.status || filter.status === "open") where.status = { in: [...OPEN_INCIDENT_STATUSES] };
    else if (filter.status !== "all") where.status = filter.status;
    if (filter.priority) where.priority = filter.priority;
    if (filter.groupId) where.groupId = filter.groupId;
    if (filter.mine && ctx.membershipId) where.assigneeId = ctx.membershipId;
    if (filter.major) where.major = true;
    const q = filter.q?.trim();
    if (q) {
      const ref = parseItsmRef(q);
      const search: Prisma.IncidentWhereInput[] = [{ title: { contains: q, mode: "insensitive" } }];
      if (ref?.kind === "incident") search.push({ number: ref.number });
      else if (/^\d+$/.test(q)) search.push({ number: Number(q) });
      where.AND = [{ OR: search }];
    }
    const [rows, total] = await Promise.all([
      tx.incident.findMany({
        where,
        orderBy: [{ priority: "asc" }, { openedAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      tx.incident.count({ where }),
    ]);
    const timers = await tx.slaTimer.findMany({
      where: { recordType: "incident", recordId: { in: rows.map((r) => r.id) }, kind: "resolution" },
    });
    const timerOf = new Map(timers.map((t) => [t.recordId, t]));
    const names = await namesFor(tx, rows.map((r) => r.assigneeId), rows.map((r) => r.groupId));
    return {
      total,
      items: rows.map((r) => {
        const t = timerOf.get(r.id);
        return {
          id: r.id,
          ref: itsmRef("incident", r.number),
          title: r.title,
          category: r.category,
          priority: r.priority,
          status: r.status as IncidentStatus,
          major: r.major,
          groupName: r.groupId ? (names.groups.get(r.groupId)?.name ?? null) : null,
          assigneeName: r.assigneeId ? (names.people.get(r.assigneeId) ?? null) : null,
          openedAt: r.openedAt.toISOString(),
          sla: t ? { atRisk: t.atRisk, breached: t.breached, breachAt: t.breachAt?.toISOString() ?? null, paused: !!t.pausedAt } : null,
        };
      }),
    };
  });
}

export interface IncidentDetail {
  id: string;
  ref: string;
  number: number;
  title: string;
  description: string | null;
  category: string;
  subcategory: string | null;
  impact: number;
  urgency: number;
  priority: number;
  status: IncidentStatus;
  channel: string;
  caller: { id: string; name: string } | null;
  group: { id: string; code: string; name: { ar: string; en: string } } | null;
  assignee: { id: string; name: string } | null;
  service: { id: string; name: string } | null;
  cis: Array<{ id: string; name: string; ciClass: string }>;
  problem: { id: string; ref: string; title: string; status: string } | null;
  causedByChange: { id: string; ref: string; title: string } | null;
  major: boolean;
  majorDeclaredAt: string | null;
  majorManager: { id: string; name: string } | null;
  pir: Pir | null;
  pirCompletedAt: string | null;
  onHoldReason: string | null;
  resolutionCode: string | null;
  resolutionNotes: string | null;
  openedAt: string;
  respondedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  sla: SlaClockView[];
  activity: ActivityView[];
  tags: ControlTagView[];
  articles: Array<{ id: string; ref: string; title: string }>;
  next: IncidentStatus[];
  canManage: boolean;
  isCaller: boolean;
  /** The external tool the incident was imported from (read-only here), or null. */
  source: string | null;
  externalKey: string | null;
  externalUrl: string | null;
}

export async function getIncident(ctx: RequestContext, id: string, now: Date = new Date()): Promise<IncidentDetail> {
  return withContext(ctx, async (tx) => {
    const row = await tx.incident.findUnique({
      where: { id },
      include: {
        cis: { include: { ci: { select: { id: true, name: true, ciClass: true } } } },
        problem: { select: { id: true, number: true, title: true, status: true } },
      },
    });
    if (!row || !canRead(ctx, row)) throw new NotFoundError("Incident");
    const ref = await tx.externalRecordRef.findUnique({
      where: { recordType_recordId: { recordType: "incident", recordId: id } },
      select: { source: true, externalKey: true, url: true },
    });
    const canManage = hasPermission(ctx, "itsm.incident:manage") && !ref;
    const [service, change, names, sla, activity, tags, links] = await Promise.all([
      row.serviceId ? tx.configurationItem.findUnique({ where: { id: row.serviceId }, select: { id: true, name: true } }) : null,
      row.causedByChangeId ? tx.changeRequest.findUnique({ where: { id: row.causedByChangeId }, select: { id: true, number: true, title: true } }) : null,
      namesFor(tx, [row.callerId, row.assigneeId, row.majorManagerId], [row.groupId]),
      slaClocks(tx, "incident", id, now),
      activityOf(tx, "incident", id),
      tagsOf(tx, "incident", id),
      tx.kbLink.findMany({ where: { recordType: "incident", recordId: id }, include: { article: { select: { id: true, number: true, title: true } } } }),
    ]);
    const person = (pid: string | null) => (pid ? { id: pid, name: names.people.get(pid) ?? "" } : null);
    const isCaller = !!ctx.membershipId && row.callerId === ctx.membershipId;
    const group = row.groupId ? names.groups.get(row.groupId) : undefined;
    return {
      id: row.id,
      ref: itsmRef("incident", row.number),
      number: row.number,
      title: row.title,
      description: row.description,
      category: row.category,
      subcategory: row.subcategory,
      impact: row.impact,
      urgency: row.urgency,
      priority: row.priority,
      status: row.status as IncidentStatus,
      channel: row.channel,
      caller: person(row.callerId),
      group: row.groupId && group ? { id: row.groupId, ...group } : null,
      assignee: person(row.assigneeId),
      service,
      cis: row.cis.map((c) => c.ci),
      problem: row.problem ? { id: row.problem.id, ref: itsmRef("problem", row.problem.number), title: row.problem.title, status: row.problem.status } : null,
      causedByChange: change ? { id: change.id, ref: itsmRef("change", change.number), title: change.title } : null,
      major: row.major,
      majorDeclaredAt: row.majorDeclaredAt?.toISOString() ?? null,
      majorManager: person(row.majorManagerId),
      pir: (row.pir as Pir | null) ?? null,
      pirCompletedAt: row.pirCompletedAt?.toISOString() ?? null,
      onHoldReason: row.onHoldReason,
      resolutionCode: row.resolutionCode,
      resolutionNotes: row.resolutionNotes,
      openedAt: row.openedAt.toISOString(),
      respondedAt: row.respondedAt?.toISOString() ?? null,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      closedAt: row.closedAt?.toISOString() ?? null,
      sla,
      // The caller sees comments and status changes, not internal work notes.
      activity: hasPermission(ctx, "itsm.incident:read") ? activity : activity.filter((a) => a.kind !== "work_note"),
      tags,
      articles: links.map((l) => ({ id: l.article.id, ref: itsmRef("kb_article", l.article.number), title: l.article.title })),
      next: canManage ? nextIncidentStatuses(row.status as IncidentStatus) : isCaller && !ref && row.status === "resolved" ? ["in_progress"] : [],
      canManage,
      isCaller,
      source: ref?.source ?? null,
      externalKey: ref?.externalKey ?? null,
      externalUrl: ref?.url ?? null,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Sweep

/** Closes incidents resolved more than N days ago (major incidents only once their report is in). */
export async function sweepIncidents(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const settings = await tenantSettings(tx, tenantId);
      const cutoff = new Date(now.getTime() - settings.itsm.autoCloseResolvedDays * 86_400_000);
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.incident
         WHERE status = 'resolved' AND resolved_at <= ${cutoff} AND (NOT major OR pir_completed_at IS NOT NULL)
         LIMIT 200 FOR UPDATE SKIP LOCKED`;
      for (const { id } of due) {
        await tx.incident.update({ where: { id }, data: { status: "closed", closedAt: now } });
        await logActivity(tx, tenantId, { recordType: "incident", recordId: id, kind: "status", data: { from: "resolved", to: "closed", auto: true }, at: now });
      }
      return due.length;
    },
    { timeoutMs: 60_000 },
  );
}
