import { Prisma, setAuditReason, type Tx } from "@murshid/db";
import {
  canInSomeScope,
  isoDate,
  isOpenTask,
  localDate,
  missingEvidence,
  newId,
  nextStatuses,
  parseRequiredEvidence,
  REASON_MIN_LENGTH,
  TASK_PRIORITIES,
  TASK_STATUSES,
  taskRef,
  transitionActor,
  transitionRule,
  type EvidenceStatus,
  type LocalizedText,
  type NotificationPayload,
  type RequiredEvidence,
  type TaskPriority,
  type TaskStatus,
} from "@murshid/shared";
import { z } from "zod";
import { audit, membershipNames, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { escalationTrail, syncReminders, upcomingReminders, type EscalationView } from "../reminders";
import { enforceSod } from "../sod";
import {
  canAssignTask,
  canClaimTask,
  canManageTask,
  canMoveTask,
  canReadTask,
  canSubmitTaskEvidence,
  visibilityFilter,
  type Actor,
  type TaskFacts,
  type VisibilityFilter,
} from "./access";
import { blockingPrerequisites } from "./graph";
import { planTasks, requiredEvidenceFor, type PlanCriterion, type PlanItem } from "./plan";

/**
 * Tasks (PLAN 3.1–3.2, docs/ARCHITECTURE.md §11). A task is the unit of compliance work: it
 * belongs to a control and a target level, names the evidence that proves it, and moves through
 * a guarded state machine. Reminders are re-planned after every change.
 */

const TitleSchema = z
  .object({ ar: z.string().trim().max(300), en: z.string().trim().max(300) })
  .refine((t) => t.ar || t.en, "A title is required");
const LongTextSchema = z.object({ ar: z.string().trim().max(8000), en: z.string().trim().max(8000) });
const DateSchema = z.iso.date();

// ---------------------------------------------------------------------------------------------
// Shared helpers

type TaskRecord = Prisma.TaskGetPayload<object>;

/** Reserves `count` consecutive numbers from a tenant counter; returns the first. */
export async function nextNumbers(tx: Tx, tenantId: string, key: string, count = 1): Promise<number> {
  if (count < 1) return 0;
  const rows = await tx.$queryRaw<Array<{ value: number }>>`
    INSERT INTO app.tenant_counter (tenant_id, key, value) VALUES (${tenantId}::uuid, ${key}, ${count})
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = app.tenant_counter.value + ${count}
    RETURNING value`;
  return Number(rows[0]!.value) - count + 1;
}

/** Whether an error (or one it wraps) names a database constraint. */
export function isConstraintError(error: unknown, name: string): boolean {
  const seen = new Set<unknown>();
  const visit = (value: unknown, depth: number): boolean => {
    if (!value || depth > 6 || seen.has(value)) return false;
    if (typeof value === "string") return value.includes(name);
    if (typeof value !== "object") return false;
    seen.add(value);
    const v = value as Record<string, unknown>;
    return ["message", "constraint", "cause", "meta", "originalMessage"].some((k) => visit(v[k], depth + 1));
  };
  return visit(error, 0);
}

async function actorOf(tx: Tx, ctx: RequestContext): Promise<Actor> {
  const groups = ctx.membershipId
    ? await tx.groupMember.findMany({ where: { membershipId: ctx.membershipId }, select: { groupId: true } })
    : [];
  return { subject: ctx.subject, membershipId: ctx.membershipId, groupIds: groups.map((g) => g.groupId) };
}

async function factsOf(tx: Tx, task: TaskRecord): Promise<TaskFacts> {
  const [control, owner, raci, mentions] = await Promise.all([
    task.controlId ? tx.control.findUnique({ where: { id: task.controlId }, select: { domainId: true } }) : null,
    task.ownerId ? tx.tenantMembership.findUnique({ where: { id: task.ownerId }, select: { departmentId: true } }) : null,
    tx.raciEntry.findMany({ where: { taskId: task.id }, select: { membershipId: true } }),
    tx.taskComment.findMany({ where: { taskId: task.id, mentions: { isEmpty: false } }, select: { mentions: true } }),
  ]);
  return {
    frameworkId: task.frameworkId,
    domainId: control?.domainId ?? null,
    groupId: task.groupId,
    ownerId: task.ownerId,
    reviewerId: task.reviewerId,
    ownerDepartmentId: owner?.departmentId ?? null,
    raciIds: raci.map((r) => r.membershipId),
    mentionedIds: [...new Set(mentions.flatMap((m) => m.mentions))],
  };
}

/** Locks the task row for the rest of the transaction. */
async function lockTask(tx: Tx, taskId: string): Promise<TaskRecord> {
  await tx.$queryRaw`SELECT id FROM app.task WHERE id = ${taskId}::uuid FOR UPDATE`;
  const task = await tx.task.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError("Task");
  return task;
}

/** Loads a task the actor may see; anything else reads as not found. */
async function visibleTask(tx: Tx, ctx: RequestContext, taskId: string, lock = false) {
  const task = lock ? await lockTask(tx, taskId) : await tx.task.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError("Task");
  const [actor, facts] = await Promise.all([actorOf(tx, ctx), factsOf(tx, task)]);
  if (!canReadTask(actor, facts)) throw new NotFoundError("Task");
  return { task, actor, facts };
}

function payloadOf(task: Pick<TaskRecord, "id" | "number" | "title" | "dueDate">, extra: Partial<NotificationPayload> = {}): NotificationPayload {
  return {
    link: `/tasks/${task.id}`,
    taskNumber: task.number,
    taskTitle: task.title as LocalizedText,
    ...(task.dueDate ? { dueDate: isoDate(task.dueDate) } : {}),
    ...extra,
  };
}

async function actorName(tx: Tx, ctx: RequestContext): Promise<string | undefined> {
  if (!ctx.membershipId) return undefined;
  return (await membershipNames(tx, [ctx.membershipId])).get(ctx.membershipId);
}

function toDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  return value === null ? null : new Date(`${value}T00:00:00Z`);
}

function checkDates(start: Date | null | undefined, due: Date | null | undefined): void {
  if (start && due && start > due) throw new ValidationError("The start date is after the due date", { field: "startDate" });
}

/** Maturity criteria per control, with their level (framework-wide criteria apply to every control). */
export async function criteriaFor(tx: Tx, controlIds: readonly string[]): Promise<Map<string, PlanCriterion[]>> {
  if (!controlIds.length) return new Map();
  const controls = await tx.control.findMany({
    where: { id: { in: [...controlIds] } },
    select: {
      id: true,
      framework: { select: { maturityModel: { select: { levels: true, criteria: true } } } },
    },
  });
  return new Map(
    controls.map((c) => {
      const model = c.framework.maturityModel;
      const levelOf = new Map((model?.levels ?? []).map((l) => [l.id, l.level]));
      const criteria = (model?.criteria ?? [])
        .filter((k) => k.controlId == null || k.controlId === c.id)
        .map((k) => ({ id: k.id, level: levelOf.get(k.levelId) ?? 0, sortOrder: k.sortOrder }))
        .sort((a, b) => a.level - b.level || a.sortOrder - b.sortOrder)
        .map(({ id, level }) => ({ id, level }));
      return [c.id, criteria];
    }),
  );
}

async function openPrerequisites(tx: Tx, taskId: string) {
  const deps = await tx.taskDependency.findMany({
    where: { taskId },
    select: { dependsOn: { select: { id: true, number: true, status: true } } },
  });
  return blockingPrerequisites(deps.map((d) => d.dependsOn));
}

/** Required evidence of a task with whether approved, unexpired evidence covers it. */
async function evidenceStatus(tx: Tx, task: TaskRecord, asOf: Date) {
  const required = parseRequiredEvidence(task.requiredEvidence);
  const links = await tx.evidenceTask.findMany({
    where: { taskId: task.id },
    select: {
      requiredKey: true,
      evidence: { select: { id: true, number: true, version: true, title: true, status: true, validUntil: true } },
    },
  });
  const flat = links.map((l) => ({ requiredKey: l.requiredKey, status: l.evidence.status as EvidenceStatus, validUntil: l.evidence.validUntil }));
  const missing = new Set(missingEvidence(required, flat, asOf).map((m) => m.key));
  return {
    required,
    missing,
    items: required.map((r) => ({
      ...r,
      satisfied: !missing.has(r.key),
      evidence: links
        .filter((l) => l.requiredKey === r.key)
        .map((l) => ({
          id: l.evidence.id,
          number: l.evidence.number,
          version: l.evidence.version,
          title: l.evidence.title,
          status: l.evidence.status as EvidenceStatus,
          validUntil: l.evidence.validUntil ? isoDate(l.evidence.validUntil) : null,
        })),
    })),
    other: links
      .filter((l) => !l.requiredKey || !required.some((r) => r.key === l.requiredKey))
      .map((l) => ({ id: l.evidence.id, number: l.evidence.number, title: l.evidence.title, status: l.evidence.status as EvidenceStatus })),
  };
}

// ---------------------------------------------------------------------------------------------
// RACI

/** Who is Responsible, Accountable, Consulted and Informed, from the task's owner and control. */
export interface RaciDirectory {
  controlOwnerOf: Map<string, string>;
  domainOwnersOf: Map<string, string[]>;
  tenantDomainOwners: string[];
  pmo: string[];
}

export async function loadRaciDirectory(tx: Tx, controlIds: readonly string[]): Promise<RaciDirectory> {
  const [statuses, assignments] = await Promise.all([
    controlIds.length
      ? tx.controlStatus.findMany({ where: { controlId: { in: [...controlIds] }, ownerId: { not: null } }, select: { controlId: true, ownerId: true } })
      : [],
    tx.roleAssignment.findMany({
      where: { role: { key: { in: ["domain_owner", "pmo"] } }, membership: { status: "active" } },
      select: { membershipId: true, scopeType: true, scopeId: true, role: { select: { key: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const domainOwnersOf = new Map<string, string[]>();
  const tenantDomainOwners: string[] = [];
  const pmo: string[] = [];
  for (const a of assignments) {
    if (a.role.key === "pmo") {
      if (!pmo.includes(a.membershipId)) pmo.push(a.membershipId);
    } else if (a.scopeType === "tenant") {
      if (!tenantDomainOwners.includes(a.membershipId)) tenantDomainOwners.push(a.membershipId);
    } else if (a.scopeType === "domain" && a.scopeId) {
      const list = domainOwnersOf.get(a.scopeId) ?? [];
      if (!list.includes(a.membershipId)) list.push(a.membershipId);
      domainOwnersOf.set(a.scopeId, list);
    }
  }
  return { controlOwnerOf: new Map(statuses.map((s) => [s.controlId, s.ownerId!])), domainOwnersOf, tenantDomainOwners, pmo };
}

export type RaciRole = "R" | "A" | "C" | "I";

/**
 * R: the owner (executor). A: the control's owner, else a domain owner, else the reviewer.
 * C: the domain's owners. I: the PMO. One person holds at most one letter, the first that applies.
 */
export function raciFor(
  task: { ownerId: string | null; reviewerId: string | null; controlId: string | null; domainId: string | null },
  dir: RaciDirectory,
): Array<{ membershipId: string; role: RaciRole }> {
  const domainOwners = [...(task.domainId ? (dir.domainOwnersOf.get(task.domainId) ?? []) : []), ...dir.tenantDomainOwners];
  const accountable = (task.controlId && dir.controlOwnerOf.get(task.controlId)) || domainOwners[0] || task.reviewerId;
  const entries: Array<{ membershipId: string; role: RaciRole }> = [];
  const add = (id: string | null | undefined, role: RaciRole) => {
    if (id && !entries.some((e) => e.membershipId === id)) entries.push({ membershipId: id, role });
  };
  add(task.ownerId, "R");
  add(accountable, "A");
  domainOwners.forEach((id) => add(id, "C"));
  dir.pmo.slice(0, 3).forEach((id) => add(id, "I"));
  return entries;
}

async function refreshRaci(tx: Tx, tenantId: string, task: TaskRecord, dir?: RaciDirectory): Promise<void> {
  const directory = dir ?? (await loadRaciDirectory(tx, task.controlId ? [task.controlId] : []));
  const control = task.controlId ? await tx.control.findUnique({ where: { id: task.controlId }, select: { domainId: true } }) : null;
  const entries = raciFor({ ...task, domainId: control?.domainId ?? null }, directory);
  await tx.raciEntry.deleteMany({ where: { taskId: task.id } });
  if (entries.length) {
    await tx.raciEntry.createMany({ data: entries.map((e) => ({ tenantId, taskId: task.id, ...e })) });
  }
}

// ---------------------------------------------------------------------------------------------
// Create and update

export const TaskCreateSchema = z.object({
  title: TitleSchema,
  description: LongTextSchema.nullish(),
  controlId: z.uuid().nullish(),
  targetLevel: z.number().int().min(0).max(5).nullish(),
  priority: z.enum(TASK_PRIORITIES).default("medium"),
  status: z.enum(["backlog", "todo"]).default("todo"),
  startDate: DateSchema.nullish(),
  dueDate: DateSchema.nullish(),
  estimateHours: z.number().int().min(0).max(2000).nullish(),
  groupId: z.uuid().nullish(),
  requiredEvidence: z.array(TitleSchema).max(20).default([]),
  dependsOnIds: z.array(z.uuid()).max(50).default([]),
});
export type TaskCreateInput = z.input<typeof TaskCreateSchema>;

export async function createTask(ctx: RequestContext, raw: TaskCreateInput): Promise<string> {
  return withContext(ctx, (tx) => insertTask(tx, ctx, raw));
}

/**
 * Creates a task inside the caller's transaction. With `authorizedBy`, the caller has already
 * authorised the creation (an approval that creates tasks: a regulatory impact, inspection gaps),
 * so the approver needs no `task:create` of their own.
 */
export async function insertTask(
  tx: Tx,
  ctx: RequestContext,
  raw: TaskCreateInput,
  options: {
    /** "approval": an approval creates the task; "setup": the setup wizard (`setup:run`, ADR 0031). */
    authorizedBy?: "approval" | "setup";
    /** The required evidence exactly as the caller built it (setup: one item per missing document). */
    requiredItems?: RequiredEvidence[];
  } = {},
): Promise<string> {
  const input = TaskCreateSchema.parse(raw);
  const startDate = toDate(input.startDate);
  const dueDate = toDate(input.dueDate);
  checkDates(startDate, dueDate);
  {
    const control = input.controlId
      ? await tx.control.findUnique({ where: { id: input.controlId }, select: { id: true, frameworkId: true, domainId: true } })
      : null;
    if (input.controlId && !control) throw new NotFoundError("Control");
    if (!options.authorizedBy) {
      requirePermission(ctx, "task:create", {
        frameworkId: control?.frameworkId,
        domainId: control?.domainId,
        groupIds: input.groupId ? [input.groupId] : [],
      });
    }
    if (input.groupId && !(await tx.group.findUnique({ where: { id: input.groupId }, select: { id: true } }))) {
      throw new NotFoundError("Group");
    }
    const criteria = control ? ((await criteriaFor(tx, [control.id])).get(control.id) ?? []) : [];
    const required: RequiredEvidence[] = options.requiredItems
      ? options.requiredItems
      : input.requiredEvidence.length
        ? requiredEvidenceFor(input.requiredEvidence, criteria, input.targetLevel ?? 0)
        : [];
    const number = await nextNumbers(tx, ctx.tenantId, "task");
    const task = await tx.task.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        number,
        title: input.title,
        description: input.description ?? undefined,
        frameworkId: control?.frameworkId ?? null,
        controlId: control?.id ?? null,
        targetLevel: input.targetLevel ?? null,
        priority: input.priority,
        status: input.status,
        startDate: startDate ?? null,
        dueDate: dueDate ?? null,
        estimateHours: input.estimateHours ?? null,
        groupId: input.groupId ?? null,
        requiredEvidence: required as object[],
        rank: number,
        createdById: ctx.membershipId,
      },
    });
    for (const dependsOnId of new Set(input.dependsOnIds)) await insertDependency(tx, ctx, task.id, dependsOnId);
    await refreshRaci(tx, ctx.tenantId, task);
    await syncReminders(tx, ctx, task);
    return task.id;
  }
}

export interface TaskFormOptions {
  controls: Array<{ id: string; label: string; frameworkCode: string; code: string; title: LocalizedText }>;
  groups: Array<{ id: string; code: string; name: LocalizedText }>;
}

/** Choices for the new-task form: controls of frameworks in use, and the tenant's teams. */
export async function taskFormOptions(ctx: RequestContext): Promise<TaskFormOptions> {
  requirePermission(ctx, "task:read");
  return withContext(ctx, async (tx) => {
    const [controls, groups] = await Promise.all([
      tx.control.findMany({
        where: { framework: { status: { not: "retired" }, isStub: false } },
        select: { id: true, code: true, title: true, framework: { select: { code: true } } },
        orderBy: [{ framework: { code: "asc" } }, { code: "asc" }],
        take: 1000,
      }),
      tx.group.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: "asc" } }),
    ]);
    return {
      controls: controls.map((c) => ({
        id: c.id,
        label: `${c.framework.code} ${c.code}`,
        frameworkCode: c.framework.code,
        code: c.code,
        title: c.title as LocalizedText,
      })),
      groups: groups.map((g) => ({ id: g.id, code: g.code, name: g.name as LocalizedText })),
    };
  });
}

export const TaskUpdateSchema = z.object({
  title: TitleSchema.optional(),
  description: LongTextSchema.nullish(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  startDate: DateSchema.nullish(),
  dueDate: DateSchema.nullish(),
  estimateHours: z.number().int().min(0).max(2000).nullish(),
  groupId: z.uuid().nullish(),
  /** Why the due date moved, when it does (recorded in the audit trail). */
  reason: z.string().trim().max(2000).optional(),
});
export type TaskUpdateInput = z.input<typeof TaskUpdateSchema>;

export async function updateTask(ctx: RequestContext, taskId: string, raw: TaskUpdateInput): Promise<void> {
  const input = TaskUpdateSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const { task, actor, facts } = await visibleTask(tx, ctx, taskId, true);
    const groupChanged = input.groupId !== undefined && input.groupId !== task.groupId;
    const otherChanges = Object.entries(input).some(([k, v]) => v !== undefined && k !== "groupId" && k !== "reason");
    if (otherChanges && !canManageTask(actor, facts)) throw new ForbiddenError("task:update");
    if (groupChanged && !canAssignTask(actor, facts) && !canManageTask(actor, facts)) throw new ForbiddenError("task:assign");
    if (!isOpenTask(task.status) && otherChanges) throw new ConflictError("A closed task cannot be edited", { code: "task_closed" });
    if (groupChanged && input.groupId && !(await tx.group.findUnique({ where: { id: input.groupId }, select: { id: true } }))) {
      throw new NotFoundError("Group");
    }
    const startDate = toDate(input.startDate);
    const dueDate = toDate(input.dueDate);
    checkDates(startDate === undefined ? task.startDate : startDate, dueDate === undefined ? task.dueDate : dueDate);
    const dueMoved = dueDate !== undefined && (dueDate?.getTime() ?? null) !== (task.dueDate?.getTime() ?? null);
    if (dueMoved && task.dueDate && input.reason) await setAuditReason(tx, input.reason);
    const updated = await tx.task.update({
      where: { id: task.id },
      data: {
        title: input.title,
        description: input.description === null ? Prisma.DbNull : input.description,
        priority: input.priority,
        startDate,
        dueDate,
        estimateHours: input.estimateHours,
        groupId: input.groupId,
      },
    });
    await syncReminders(tx, ctx, updated);
    if (dueMoved && updated.ownerId) {
      await notify(tx, ctx.tenantId, {
        type: "task.status_changed",
        recipientIds: [updated.ownerId],
        actorId: ctx.membershipId,
        payload: payloadOf(updated, { status: updated.status, actorName: await actorName(tx, ctx) }),
      });
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Assignment (the assignment engine decides who; this applies it)

export type AssigneeKind = "owner" | "reviewer";

/**
 * Sets a task's owner or reviewer inside the caller's transaction: checks that the owner is not
 * also the reviewer, refreshes the RACI and reminders, and notifies the new assignee. The caller
 * checks `task:assign` and records the assignment decision.
 */
export async function setAssignee(
  tx: Tx,
  ctx: RequestContext,
  taskId: string,
  kind: AssigneeKind,
  membershipId: string | null,
): Promise<TaskRecord> {
  const task = await lockTask(tx, taskId);
  if (!isOpenTask(task.status)) throw new ConflictError("A closed task cannot be reassigned", { code: "task_closed" });
  if (membershipId) {
    const member = await tx.tenantMembership.findUnique({ where: { id: membershipId }, select: { status: true } });
    if (!member || member.status !== "active") throw new ValidationError("Choose an active member", { field: kind });
  }
  const ownerId = kind === "owner" ? membershipId : task.ownerId;
  const reviewerId = kind === "reviewer" ? membershipId : task.reviewerId;
  if (ownerId && reviewerId) {
    await enforceSod(tx, ctx, {
      rule: "task_owner_reviewer",
      actorId: ownerId,
      conflictingIds: [reviewerId],
      entityType: "task",
      entityId: task.id,
    });
  }
  const previous = kind === "owner" ? task.ownerId : task.reviewerId;
  const updated = await tx.task.update({ where: { id: task.id }, data: kind === "owner" ? { ownerId } : { reviewerId } });
  await refreshRaci(tx, ctx.tenantId, updated);
  await syncReminders(tx, ctx, updated);
  if (membershipId && membershipId !== previous) {
    await notify(tx, ctx.tenantId, {
      type: kind === "owner" ? "task.assigned" : "task.review_assigned",
      recipientIds: [membershipId],
      actorId: ctx.membershipId,
      payload: payloadOf(updated, { actorName: await actorName(tx, ctx) }),
    });
  }
  return updated;
}

/** A group member takes an unowned task of their group. */
export async function claimTask(ctx: RequestContext, taskId: string): Promise<void> {
  await withContext(ctx, async (tx) => {
    const { actor, facts } = await visibleTask(tx, ctx, taskId, true);
    if (!canClaimTask(actor, facts)) throw new ForbiddenError("task:execute");
    await setAssignee(tx, ctx, taskId, "owner", ctx.membershipId);
    await audit(tx, ctx, { action: "task.claim", entityType: "task", entityId: taskId });
  });
}

// ---------------------------------------------------------------------------------------------
// State machine

export const TransitionSchema = z.object({
  to: z.enum(TASK_STATUSES),
  reason: z.string().trim().max(2000).optional(),
});
export type TransitionInput = z.input<typeof TransitionSchema>;

export type MoveBlocker = "owner" | "dependencies" | "evidence" | "segregation";

export interface MoveOption {
  to: TaskStatus;
  needsReason: boolean;
  blockers: MoveBlocker[];
}

function blockersFor(
  rule: NonNullable<ReturnType<typeof transitionRule>>,
  state: { ownerId: string | null; openPrerequisites: number; missingEvidence: number; me: string | null },
): MoveBlocker[] {
  const blockers: MoveBlocker[] = [];
  if (rule.owner && !state.ownerId) blockers.push("owner");
  if (rule.dependenciesDone && state.openPrerequisites > 0) blockers.push("dependencies");
  if (rule.evidenceApproved && state.missingEvidence > 0) blockers.push("evidence");
  if (rule.notOwner && state.ownerId && state.ownerId === state.me) blockers.push("segregation");
  return blockers;
}

/** The moves the actor may make from the task's status, with what still stands in the way. */
export function moveOptions(
  actor: Actor,
  facts: TaskFacts,
  status: TaskStatus,
  state: { openPrerequisites: number; missingEvidence: number },
): MoveOption[] {
  return nextStatuses(status)
    .filter((to) => canMoveTask(actor, facts, status, to))
    .map((to) => {
      const rule = transitionRule(status, to)!;
      return {
        to,
        needsReason: !!rule.reason,
        blockers: blockersFor(rule, { ownerId: facts.ownerId, me: actor.membershipId, ...state }),
      };
    });
}

export async function transitionTask(ctx: RequestContext, taskId: string, raw: TransitionInput): Promise<TaskStatus> {
  const input = TransitionSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const { task, actor, facts } = await visibleTask(tx, ctx, taskId, true);
    const from = task.status as TaskStatus;
    const to = input.to;
    if (from === to) return to;
    const rule = transitionRule(from, to);
    if (!rule) throw new ConflictError(`A task cannot move from ${from} to ${to}`, { code: "invalid_transition", from, to });
    if (!canMoveTask(actor, facts, from, to)) {
      throw new ForbiddenError(transitionActor(from, to) === "executor" ? "task:execute" : "task:update");
    }
    const reason = input.reason?.trim() || undefined;
    if (rule.reason && (!reason || reason.length < REASON_MIN_LENGTH)) {
      throw new ValidationError(`Give a reason of at least ${REASON_MIN_LENGTH} characters`, { field: "reason" });
    }
    if (rule.owner && !task.ownerId) throw new ConflictError("Assign an owner first", { code: "owner_required" });
    if (rule.dependenciesDone) {
      const open = await openPrerequisites(tx, task.id);
      if (open.length) {
        throw new ConflictError("Prerequisite tasks are not done", {
          code: "dependencies_open",
          tasks: open.map((t) => taskRef(t.number)),
        });
      }
    }
    if (rule.evidenceApproved) {
      const { missing } = await evidenceStatus(tx, task, new Date());
      if (missing.size) {
        throw new ConflictError("Required evidence is not approved yet", { code: "evidence_missing", keys: [...missing] });
      }
    }
    if (rule.notOwner && task.ownerId) {
      await enforceSod(tx, ctx, {
        rule: "task_owner_reviewer",
        conflictingIds: [task.ownerId],
        entityType: "task",
        entityId: task.id,
      });
    }
    if (reason) await setAuditReason(tx, reason);
    const updated = await tx.task.update({
      where: { id: task.id },
      data: {
        status: to,
        blockedReason: to === "blocked" ? (reason ?? null) : null,
        completedAt: to === "done" ? new Date() : from === "done" ? null : task.completedAt,
      },
    });
    await syncReminders(tx, ctx, updated);

    const name = await actorName(tx, ctx);
    await notify(tx, ctx.tenantId, {
      type: "task.status_changed",
      recipientIds: [updated.ownerId, updated.reviewerId],
      actorId: ctx.membershipId,
      payload: payloadOf(updated, { status: to, actorName: name, ...(reason ? { reason } : {}) }),
    });
    if (to === "done" || to === "cancelled") await notifyUnblocked(tx, ctx, updated.id);
    return to;
  });
}

/** Tells the owners of dependent tasks when their last open prerequisite closes. */
async function notifyUnblocked(tx: Tx, ctx: RequestContext, taskId: string): Promise<void> {
  const dependents = await tx.taskDependency.findMany({
    where: { dependsOnId: taskId },
    select: { task: { select: { id: true, number: true, title: true, dueDate: true, ownerId: true, status: true } } },
  });
  for (const { task } of dependents) {
    if (!isOpenTask(task.status as TaskStatus) || !task.ownerId) continue;
    if ((await openPrerequisites(tx, task.id)).length) continue;
    await notify(tx, ctx.tenantId, {
      type: "task.unblocked",
      recipientIds: [task.ownerId],
      actorId: ctx.membershipId,
      dedupeKey: `unblocked:${task.id}:${taskId}`,
      payload: payloadOf(task),
    });
  }
}

/** Places a task between two neighbours on a board column. */
export async function rankTask(ctx: RequestContext, taskId: string, between: { before?: string | null; after?: string | null }): Promise<void> {
  await withContext(ctx, async (tx) => {
    const { actor, facts } = await visibleTask(tx, ctx, taskId);
    if (!canManageTask(actor, facts) && facts.ownerId !== ctx.membershipId) throw new ForbiddenError("task:update");
    const ids = [between.before, between.after].filter((x): x is string => !!x);
    const neighbours = ids.length ? await tx.task.findMany({ where: { id: { in: ids } }, select: { id: true, rank: true } }) : [];
    const rankOf = (id?: string | null) => neighbours.find((n) => n.id === id)?.rank;
    const lo = rankOf(between.after);
    const hi = rankOf(between.before);
    const rank = lo != null && hi != null ? (lo + hi) / 2 : lo != null ? lo + 1 : hi != null ? hi - 1 : 0;
    await tx.task.update({ where: { id: taskId }, data: { rank } });
  });
}

// ---------------------------------------------------------------------------------------------
// Dependencies

async function insertDependency(tx: Tx, ctx: RequestContext, taskId: string, dependsOnId: string): Promise<void> {
  if (taskId === dependsOnId) throw new ConflictError("A task cannot depend on itself", { code: "dependency_cycle" });
  const prerequisite = await tx.task.findUnique({ where: { id: dependsOnId } });
  if (!prerequisite) throw new NotFoundError("Task");
  const actor = await actorOf(tx, ctx);
  if (!canReadTask(actor, await factsOf(tx, prerequisite))) throw new NotFoundError("Task");
  try {
    // The trigger checks for cycles under a per-tenant lock; a savepoint keeps the transaction usable.
    await tx.$executeRaw`SAVEPOINT task_dependency`;
    await tx.$executeRaw`
      INSERT INTO app.task_dependency (tenant_id, task_id, depends_on_id)
      VALUES (${ctx.tenantId}::uuid, ${taskId}::uuid, ${dependsOnId}::uuid)
      ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`RELEASE SAVEPOINT task_dependency`;
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT task_dependency`;
    if (isConstraintError(error, "task_dependency_no_cycle")) {
      throw new ConflictError("This dependency would create a cycle", { code: "dependency_cycle" });
    }
    throw error;
  }
}

export async function addDependency(ctx: RequestContext, taskId: string, dependsOnId: string): Promise<void> {
  await withContext(ctx, async (tx) => {
    const { actor, facts } = await visibleTask(tx, ctx, taskId);
    if (!canManageTask(actor, facts)) throw new ForbiddenError("task:update");
    await insertDependency(tx, ctx, taskId, dependsOnId);
  });
}

export async function removeDependency(ctx: RequestContext, taskId: string, dependsOnId: string): Promise<void> {
  await withContext(ctx, async (tx) => {
    const { actor, facts } = await visibleTask(tx, ctx, taskId);
    if (!canManageTask(actor, facts)) throw new ForbiddenError("task:update");
    await tx.taskDependency.deleteMany({ where: { taskId, dependsOnId } });
  });
}

// ---------------------------------------------------------------------------------------------
// Comments

export const CommentSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  mentions: z.array(z.uuid()).max(20).default([]),
});
export type CommentInput = z.input<typeof CommentSchema>;

export async function addComment(ctx: RequestContext, taskId: string, raw: CommentInput): Promise<string> {
  const input = CommentSchema.parse(raw);
  if (!ctx.membershipId) throw new ForbiddenError("task:read");
  const authorId = ctx.membershipId;
  return withContext(ctx, async (tx) => {
    const { task } = await visibleTask(tx, ctx, taskId);
    const mentioned = input.mentions.length
      ? (await tx.tenantMembership.findMany({ where: { id: { in: input.mentions }, status: "active" }, select: { id: true } })).map((m) => m.id)
      : [];
    const id = newId();
    await tx.taskComment.create({
      data: { id, tenantId: ctx.tenantId, taskId, authorId, body: input.body, mentions: mentioned },
    });
    const name = await actorName(tx, ctx);
    const excerpt = input.body.length > 200 ? `${input.body.slice(0, 199)}…` : input.body;
    await notify(tx, ctx.tenantId, {
      type: "task.mentioned",
      recipientIds: mentioned,
      actorId: authorId,
      dedupeKey: `comment:${id}`,
      payload: payloadOf(task, { actorName: name, excerpt }),
    });
    await notify(tx, ctx.tenantId, {
      type: "task.commented",
      recipientIds: [task.ownerId, task.reviewerId].filter((r) => r && !mentioned.includes(r)),
      actorId: authorId,
      dedupeKey: `comment:${id}`,
      payload: payloadOf(task, { actorName: name, excerpt }),
    });
    return id;
  });
}

// ---------------------------------------------------------------------------------------------
// Generating tasks from an approved roadmap

export interface GenerationResult {
  created: number;
  skipped: number;
  taskIds: string[];
}

/**
 * Turns an approved roadmap into tasks: one per roadmap item and control, with the target level,
 * the required evidence (mapped to the maturity criteria) and the item's dependencies. Running it
 * again only adds tasks that are missing. The roadmap becomes active.
 */
export async function generateTasksFromRoadmap(ctx: RequestContext, roadmapId: string): Promise<GenerationResult> {
  if (!canInSomeScope(ctx.subject, "task:create")) throw new ForbiddenError("task:create");
  return withContext(ctx, async (tx) => {
    await tx.$queryRaw`SELECT id FROM app.roadmap WHERE id = ${roadmapId}::uuid FOR UPDATE`;
    const roadmap = await tx.roadmap.findUnique({
      where: { id: roadmapId },
      include: {
        phases: {
          orderBy: { sortOrder: "asc" },
          include: { milestones: { orderBy: { sortOrder: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } } } } },
        },
      },
    });
    if (!roadmap) throw new NotFoundError("Roadmap");
    if (roadmap.status !== "approved" && roadmap.status !== "active") {
      throw new ConflictError("Only an approved roadmap can be turned into tasks", { code: "roadmap_not_approved" });
    }
    const items: PlanItem[] = roadmap.phases.flatMap((phase, phaseIndex) =>
      phase.milestones.flatMap((m) =>
        m.items.map((i) => ({
          id: i.id,
          title: i.title as LocalizedText,
          description: i.description as LocalizedText | null,
          controlIds: i.controlIds,
          targetLevel: i.targetLevel,
          effortDays: i.effortDays,
          dependsOnIds: i.dependsOnIds,
          requiredEvidence: (i.requiredEvidence as LocalizedText[]) ?? [],
          milestoneId: m.id,
          dueDate: m.dueDate,
          phaseStart: phase.startDate,
          phaseIndex,
        })),
      ),
    );
    const controlIds = [...new Set(items.flatMap((i) => i.controlIds))];
    const controls = await tx.control.findMany({
      where: { id: { in: controlIds } },
      select: { id: true, frameworkId: true, domainId: true },
    });
    const controlOf = new Map(controls.map((c) => [c.id, c]));
    for (const c of controls) requirePermission(ctx, "task:create", { frameworkId: c.frameworkId, domainId: c.domainId });

    const [criteria, existing, directory] = await Promise.all([
      criteriaFor(tx, controlIds),
      tx.task.findMany({ where: { roadmapItemId: { in: items.map((i) => i.id) } }, select: { id: true, roadmapItemId: true, controlId: true } }),
      loadRaciDirectory(tx, controlIds),
    ]);
    const idOf = new Map(existing.map((t) => [`${t.roadmapItemId}:${t.controlId}`, t.id]));
    const known = items.map((i) => ({ ...i, controlIds: i.controlIds.filter((c) => controlOf.has(c)) }));
    const plan = planTasks(known, (id) => criteria.get(id) ?? []);
    const fresh = plan.filter((p) => !idOf.has(p.key));
    for (const p of fresh) idOf.set(p.key, newId());

    if (fresh.length) {
      const first = await nextNumbers(tx, ctx.tenantId, "task", fresh.length);
      await tx.task.createMany({
        data: fresh.map((p, i) => ({
          id: idOf.get(p.key)!,
          tenantId: ctx.tenantId,
          number: first + i,
          title: p.title,
          description: p.description ?? undefined,
          frameworkId: controlOf.get(p.controlId)!.frameworkId,
          controlId: p.controlId,
          targetLevel: p.targetLevel,
          roadmapId: roadmap.id,
          roadmapItemId: p.itemId,
          milestoneId: p.milestoneId,
          status: "todo" as const,
          priority: p.priority,
          startDate: p.startDate,
          dueDate: p.dueDate,
          estimateHours: p.estimateHours,
          requiredEvidence: p.requiredEvidence as object[],
          rank: first + i,
          createdById: ctx.membershipId,
        })),
      });
      const edges = fresh.flatMap((p) =>
        p.dependsOnKeys.map((k) => ({ tenantId: ctx.tenantId, taskId: idOf.get(p.key)!, dependsOnId: idOf.get(k)! })),
      );
      if (edges.length) await tx.taskDependency.createMany({ data: edges, skipDuplicates: true });
      await tx.raciEntry.createMany({
        data: fresh.flatMap((p) =>
          raciFor(
            { ownerId: null, reviewerId: null, controlId: p.controlId, domainId: controlOf.get(p.controlId)!.domainId },
            directory,
          ).map((e) => ({ tenantId: ctx.tenantId, taskId: idOf.get(p.key)!, ...e })),
        ),
        skipDuplicates: true,
      });
    }
    if (roadmap.status === "approved") {
      await tx.roadmap.update({ where: { id: roadmap.id }, data: { status: "active" } });
    }
    await audit(tx, ctx, {
      action: "roadmap.tasks_generated",
      entityType: "roadmap",
      entityId: roadmap.id,
      metadata: { created: fresh.length, skipped: plan.length - fresh.length },
    });
    return {
      created: fresh.length,
      skipped: plan.length - fresh.length,
      taskIds: fresh.map((p) => idOf.get(p.key)!),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface PersonRef {
  id: string;
  name: string;
}

export interface TaskRow {
  id: string;
  number: number;
  ref: string;
  title: LocalizedText;
  status: TaskStatus;
  priority: TaskPriority;
  startDate: string | null;
  dueDate: string | null;
  overdue: boolean;
  control: { id: string; code: string; frameworkCode: string } | null;
  targetLevel: number | null;
  owner: PersonRef | null;
  reviewer: PersonRef | null;
  group: { id: string; code: string; name: LocalizedText } | null;
  estimateHours: number | null;
  rank: number;
  dependsOnIds: string[];
  openPrerequisites: number;
  evidence: { required: number; approved: number };
  escalated: boolean;
  roadmapId: string | null;
  milestoneId: string | null;
}

export const TaskFilterSchema = z.object({
  status: z.array(z.enum(TASK_STATUSES)).optional(),
  open: z.boolean().optional(),
  mine: z.boolean().optional(),
  reviewing: z.boolean().optional(),
  ownerId: z.uuid().optional(),
  groupId: z.uuid().optional(),
  controlId: z.uuid().optional(),
  frameworkId: z.uuid().optional(),
  roadmapId: z.uuid().optional(),
  dueFrom: DateSchema.optional(),
  dueTo: DateSchema.optional(),
  overdue: z.boolean().optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.number().int().min(1).max(1000).default(500),
});
export type TaskFilter = z.input<typeof TaskFilterSchema>;

async function visibleWhere(tx: Tx, f: VisibilityFilter): Promise<Prisma.TaskWhereInput> {
  if (f.all) return {};
  const or: Prisma.TaskWhereInput[] = [];
  if (f.frameworkIds.length) or.push({ frameworkId: { in: f.frameworkIds } });
  if (f.domainIds.length) or.push({ control: { domainId: { in: f.domainIds } } });
  const groups = [...new Set([...f.groupIds, ...f.memberOfGroupIds])];
  if (groups.length) or.push({ groupId: { in: groups } });
  if (f.departmentIds.length) {
    const members = await tx.tenantMembership.findMany({ where: { departmentId: { in: f.departmentIds } }, select: { id: true } });
    if (members.length) or.push({ ownerId: { in: members.map((m) => m.id) } });
  }
  if (f.membershipId) {
    const me = f.membershipId;
    or.push(
      { ownerId: me },
      { reviewerId: me },
      { raci: { some: { membershipId: me } } },
      { comments: { some: { mentions: { has: me } } } },
    );
  }
  return or.length ? { OR: or } : { id: { in: [] } };
}

function today(ctx: RequestContext): string {
  return localDate(new Date(), ctx.settings.timeZone);
}

export async function listTasks(ctx: RequestContext, raw: TaskFilter = {}): Promise<TaskRow[]> {
  const filter = TaskFilterSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const actor = await actorOf(tx, ctx);
    const now = today(ctx);
    const and: Prisma.TaskWhereInput[] = [await visibleWhere(tx, visibilityFilter(actor))];
    if (filter.status?.length) and.push({ status: { in: filter.status } });
    if (filter.open) and.push({ status: { notIn: ["done", "cancelled"] } });
    if (filter.mine) and.push({ ownerId: ctx.membershipId ?? "00000000-0000-0000-0000-000000000000" });
    if (filter.reviewing) and.push({ reviewerId: ctx.membershipId ?? "00000000-0000-0000-0000-000000000000" });
    if (filter.ownerId) and.push({ ownerId: filter.ownerId });
    if (filter.groupId) and.push({ groupId: filter.groupId });
    if (filter.controlId) and.push({ controlId: filter.controlId });
    if (filter.frameworkId) and.push({ frameworkId: filter.frameworkId });
    if (filter.roadmapId) and.push({ roadmapId: filter.roadmapId });
    if (filter.dueFrom) and.push({ dueDate: { gte: toDate(filter.dueFrom)! } });
    if (filter.dueTo) and.push({ dueDate: { lte: toDate(filter.dueTo)! } });
    if (filter.overdue) and.push({ dueDate: { lt: toDate(now)! }, status: { notIn: ["done", "cancelled"] } });
    if (filter.q) {
      const number = Number(filter.q.replace(/^T-?/i, ""));
      and.push({
        OR: [
          { title: { path: ["ar"], string_contains: filter.q } },
          { title: { path: ["en"], string_contains: filter.q } },
          ...(Number.isInteger(number) && number > 0 ? [{ number }] : []),
        ],
      });
    }
    const tasks = await tx.task.findMany({
      where: { AND: and },
      orderBy: [{ rank: "asc" }, { number: "asc" }],
      take: filter.limit,
      include: {
        control: { select: { id: true, code: true, framework: { select: { code: true } } } },
        dependsOn: { select: { dependsOnId: true, dependsOn: { select: { status: true } } } },
        evidence: { select: { requiredKey: true, evidence: { select: { status: true, validUntil: true } } } },
        escalations: { where: { acknowledgedAt: null }, select: { dueDate: true } },
      },
    });
    return toRows(tx, tasks, now);
  });
}

type ListedTask = TaskRecord & {
  control: { id: string; code: string; framework: { code: string } } | null;
  dependsOn: Array<{ dependsOnId: string; dependsOn: { status: string } }>;
  evidence: Array<{ requiredKey: string | null; evidence: { status: string; validUntil: Date | null } }>;
  escalations: Array<{ dueDate: Date }>;
};

async function toRows(tx: Tx, tasks: ListedTask[], now: string): Promise<TaskRow[]> {
  const names = await membershipNames(tx, tasks.flatMap((t) => [t.ownerId, t.reviewerId]));
  const groupIds = [...new Set(tasks.map((t) => t.groupId).filter((g): g is string => !!g))];
  const groups = groupIds.length
    ? await tx.group.findMany({ where: { id: { in: groupIds } }, select: { id: true, code: true, name: true } })
    : [];
  const groupOf = new Map(groups.map((g) => [g.id, { id: g.id, code: g.code, name: g.name as LocalizedText }]));
  const person = (id: string | null) => (id ? { id, name: names.get(id) ?? "—" } : null);
  const asOf = new Date();
  return tasks.map((t) => {
    const status = t.status as TaskStatus;
    const required = parseRequiredEvidence(t.requiredEvidence);
    const links = t.evidence.map((e) => ({ requiredKey: e.requiredKey, status: e.evidence.status as EvidenceStatus, validUntil: e.evidence.validUntil }));
    const due = t.dueDate ? isoDate(t.dueDate) : null;
    return {
      id: t.id,
      number: t.number,
      ref: taskRef(t.number),
      title: t.title as LocalizedText,
      status,
      priority: t.priority as TaskPriority,
      startDate: t.startDate ? isoDate(t.startDate) : null,
      dueDate: due,
      overdue: !!due && due < now && isOpenTask(status),
      control: t.control ? { id: t.control.id, code: t.control.code, frameworkCode: t.control.framework.code } : null,
      targetLevel: t.targetLevel,
      owner: person(t.ownerId),
      reviewer: person(t.reviewerId),
      group: t.groupId ? (groupOf.get(t.groupId) ?? null) : null,
      estimateHours: t.estimateHours,
      rank: t.rank,
      dependsOnIds: t.dependsOn.map((d) => d.dependsOnId),
      openPrerequisites: blockingPrerequisites(t.dependsOn.map((d) => d.dependsOn)).length,
      evidence: { required: required.length, approved: required.length - missingEvidence(required, links, asOf).length },
      escalated: isOpenTask(status) && t.escalations.some((e) => !!t.dueDate && e.dueDate.getTime() === t.dueDate.getTime()),
      roadmapId: t.roadmapId,
      milestoneId: t.milestoneId,
    };
  });
}

export interface TaskDetail extends TaskRow {
  description: LocalizedText | null;
  blockedReason: string | null;
  completedAt: Date | null;
  createdAt: Date;
  createdBy: PersonRef | null;
  roadmap: { id: string; goalId: string; version: number } | null;
  requiredEvidence: Array<
    RequiredEvidence & {
      satisfied: boolean;
      evidence: Array<{ id: string; number: number; version: number; title: string; status: EvidenceStatus; validUntil: string | null }>;
    }
  >;
  otherEvidence: Array<{ id: string; number: number; title: string; status: EvidenceStatus }>;
  prerequisites: Array<{ id: string; ref: string; title: LocalizedText; status: TaskStatus }>;
  dependents: Array<{ id: string; ref: string; title: LocalizedText; status: TaskStatus }>;
  comments: Array<{ id: string; author: PersonRef; body: string; mentions: PersonRef[]; createdAt: Date }>;
  raci: Array<PersonRef & { role: RaciRole }>;
  escalations: Array<EscalationView & { recipients: PersonRef[]; acknowledgedBy: PersonRef | null; canAcknowledge: boolean }>;
  reminders: Array<{ id: string; offsetDays: number; scheduledFor: Date; sentAt: Date | null }>;
  decisions: Array<{
    id: string;
    kind: "executor" | "reviewer";
    chosen: PersonRef;
    recommended: PersonRef | null;
    overridden: boolean;
    reason: string | null;
    decidedBy: PersonRef;
    createdAt: Date;
  }>;
  moves: MoveOption[];
  can: { update: boolean; assign: boolean; claim: boolean; comment: boolean; submitEvidence: boolean };
}

export async function getTask(ctx: RequestContext, taskId: string): Promise<TaskDetail> {
  return withContext(ctx, async (tx) => {
    const { task, actor, facts } = await visibleTask(tx, ctx, taskId);
    const full = await tx.task.findUniqueOrThrow({
      where: { id: task.id },
      include: {
        control: { select: { id: true, code: true, framework: { select: { code: true } } } },
        dependsOn: { select: { dependsOnId: true, dependsOn: { select: { id: true, number: true, title: true, status: true } } } },
        dependents: { select: { task: { select: { id: true, number: true, title: true, status: true } } } },
        evidence: { select: { requiredKey: true, evidence: { select: { status: true, validUntil: true } } } },
        escalations: { where: { acknowledgedAt: null }, select: { dueDate: true } },
        comments: { orderBy: { createdAt: "asc" } },
        raci: true,
        decisions: { orderBy: { createdAt: "asc" } },
      },
    });
    const now = today(ctx);
    const [row] = await toRows(tx, [full], now);
    const [ev, trail, reminders, roadmap] = await Promise.all([
      evidenceStatus(tx, task, new Date()),
      escalationTrail(tx, task.id),
      upcomingReminders(tx, task.id),
      task.roadmapId ? tx.roadmap.findUnique({ where: { id: task.roadmapId }, select: { id: true, goalId: true, version: true } }) : null,
    ]);
    const names = await membershipNames(tx, [
      task.createdById,
      ...full.comments.flatMap((c) => [c.authorId, ...c.mentions]),
      ...full.raci.map((r) => r.membershipId),
      ...trail.flatMap((e) => [...e.recipientIds, e.acknowledgedById]),
      ...full.decisions.flatMap((d) => [d.chosenId, d.recommendedId, d.decidedById]),
    ]);
    const person = (id: string | null | undefined): PersonRef | null => (id ? { id, name: names.get(id) ?? "—" } : null);
    const status = task.status as TaskStatus;
    const raciOrder: RaciRole[] = ["R", "A", "C", "I"];
    return {
      ...row!,
      description: task.description as LocalizedText | null,
      blockedReason: task.blockedReason,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
      createdBy: person(task.createdById),
      roadmap,
      requiredEvidence: ev.items,
      otherEvidence: ev.other,
      prerequisites: full.dependsOn.map((d) => ({
        id: d.dependsOn.id,
        ref: taskRef(d.dependsOn.number),
        title: d.dependsOn.title as LocalizedText,
        status: d.dependsOn.status as TaskStatus,
      })),
      dependents: full.dependents.map((d) => ({
        id: d.task.id,
        ref: taskRef(d.task.number),
        title: d.task.title as LocalizedText,
        status: d.task.status as TaskStatus,
      })),
      comments: full.comments.map((c) => ({
        id: c.id,
        author: person(c.authorId)!,
        body: c.body,
        mentions: c.mentions.map((m) => person(m)!),
        createdAt: c.createdAt,
      })),
      raci: full.raci
        .map((r) => ({ ...person(r.membershipId)!, role: r.role as RaciRole }))
        .sort((a, b) => raciOrder.indexOf(a.role) - raciOrder.indexOf(b.role)),
      escalations: trail.map((e) => ({
        ...e,
        recipients: e.recipientIds.map((id) => person(id)!),
        acknowledgedBy: person(e.acknowledgedById),
        canAcknowledge: !e.acknowledgedAt && !!ctx.membershipId && e.recipientIds.includes(ctx.membershipId),
      })),
      reminders: reminders.map((r) => ({ id: r.id, offsetDays: r.offsetDays, scheduledFor: r.scheduledFor, sentAt: r.sentAt })),
      decisions: full.decisions.map((d) => ({
        id: d.id,
        kind: d.kind as "executor" | "reviewer",
        chosen: person(d.chosenId)!,
        recommended: person(d.recommendedId),
        overridden: d.overridden,
        reason: d.reason,
        decidedBy: person(d.decidedById)!,
        createdAt: d.createdAt,
      })),
      moves: moveOptions(actor, facts, status, {
        openPrerequisites: row!.openPrerequisites,
        missingEvidence: ev.missing.size,
      }),
      can: {
        update: canManageTask(actor, facts) && isOpenTask(status),
        assign: canAssignTask(actor, facts) && isOpenTask(status),
        claim: canClaimTask(actor, facts) && isOpenTask(status),
        comment: !!ctx.membershipId,
        submitEvidence: isOpenTask(status) && canSubmitTaskEvidence(actor, facts),
      },
    };
  });
}

/** The task's facts and the actor, for other modules that guard task actions (evidence, assignment). */
export async function taskAccess(tx: Tx, ctx: RequestContext, taskId: string) {
  return visibleTask(tx, ctx, taskId);
}

/** Members a comment can mention: active people in the tenant, by name. */
export async function mentionCandidates(ctx: RequestContext, query: string, limit = 8): Promise<PersonRef[]> {
  const q = query.trim();
  return withContext(ctx, async (tx) => {
    const rows = await tx.tenantMembership.findMany({
      where: { status: "active", ...(q ? { user: { name: { contains: q, mode: "insensitive" } } } : {}) },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { user: { name: "asc" } },
      take: limit,
    });
    return rows.map((r) => ({ id: r.id, name: r.user.name }));
  });
}
