import { setAuditReason, withTenant, type Prisma, type Tx } from "@murshid/db";
import {
  can,
  canInSomeScope,
  isoDate,
  localDate,
  newId,
  OPEN_TASK_STATUSES,
  parseTenantSettings,
  REASON_MIN_LENGTH,
  taskRef,
  weekStart,
  type Assignment,
  type LocalizedText,
  type ResourceScope,
  type ScopeType,
  type Subject,
  type TaskPriority,
  type TaskStatus,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { membershipNames, rolePermissions, withContext, type RequestContext } from "../context";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { canAssignTask, setAssignee, taskAccess, taskResource } from "../tasks";
import {
  DEFAULT_TASK_HOURS,
  healthFlags,
  loadIndex,
  OVERRIDABLE_EXCLUSIONS,
  parseAvailability,
  parseRequiredSkills,
  rankCandidates,
  suggestReviewers,
  type AssignmentPolicy,
  type Availability,
  type CandidateFacts,
  type ExcludedCandidate,
  type HealthFlag,
  type Ranking,
  type ReviewerSuggestion,
  type ScoredCandidate,
  type TaskNeeds,
} from "./engine";

/**
 * Smart assignment (PLAN 3.4): recommendations with a score breakdown, accept or override with a
 * reason, an append-only decision history, and team health with rebalancing suggestions.
 */

const DAY = 86_400_000;

export function policyOf(settings: TenantSettings): AssignmentPolicy {
  return {
    weights: { ...settings.assignment.weights },
    capacityCap: settings.assignment.capacityCap,
    horizonWeeks: settings.assignment.horizonWeeks,
  };
}

// ---------------------------------------------------------------------------------------------
// The workforce: everyone who may execute tasks somewhere, with their load and record

interface WorkforceMember {
  membershipId: string;
  name: string;
  departmentId: string | null;
  departmentName: LocalizedText | null;
  subject: Subject;
  skills: Record<string, number>;
  certifications: string[];
  capacityHoursPerWeek: number;
  availability: Availability;
  /** Open tasks they own, with hours (estimate or default) and whether overdue. */
  open: Array<{ id: string; hours: number; overdue: boolean; inHorizon: boolean; status: TaskStatus; priority: TaskPriority; dueDate: string | null }>;
  completed: number;
  onTime: number;
  domainIds: string[];
  controlIds: string[];
  domainOwnerOf: string[];
  domainOwnerTenantWide: boolean;
  reviewLoad: number;
}

function subjectOf(assignments: Array<{ scopeType: ScopeType; scopeId: string | null; role: { key: string; isSystem: boolean; permissions: string[] } }>): Subject {
  const list: Assignment[] = assignments.map((a) => ({
    roleKey: a.role.key,
    permissions: rolePermissions(a.role),
    scopeType: a.scopeType,
    scopeId: a.scopeId,
  }));
  return { assignments: list };
}

async function loadWorkforce(tx: Tx, settings: TenantSettings, now: Date, options: { includeReviewers?: boolean } = {}): Promise<WorkforceMember[]> {
  const today = localDate(now, settings.timeZone);
  const horizonEnd = new Date(now.getTime() + settings.assignment.horizonWeeks * 7 * DAY);
  const members = await tx.tenantMembership.findMany({
    where: { status: "active" },
    select: {
      id: true,
      departmentId: true,
      department: { select: { name: true } },
      user: { select: { name: true } },
      profile: { select: { capacityHoursPerWeek: true, availability: true } },
      skills: { select: { level: true, skill: { select: { key: true } } } },
      certifications: { select: { code: true, expiresAt: true } },
      roleAssignments: { select: { scopeType: true, scopeId: true, role: { select: { key: true, isSystem: true, permissions: true } } } },
    },
  });
  const pool = members
    .map((m) => ({ m, subject: subjectOf(m.roleAssignments) }))
    .filter(
      ({ subject }) =>
        canInSomeScope(subject, "task:execute") ||
        (options.includeReviewers && (canInSomeScope(subject, "evidence:approve") || canInSomeScope(subject, "task:update"))),
    );
  const ids = pool.map(({ m }) => m.id);
  const yearAgo = new Date(now.getTime() - 365 * DAY);
  // Open work task by task; the track record and the controls worked on as per-person aggregates,
  // so the cost follows the number of people, not the size of the task history (load test, 6.5).
  const [open, record, worked, reviewing] = await Promise.all([
    tx.task.findMany({
      where: { ownerId: { in: ids }, status: { in: [...OPEN_TASK_STATUSES] } },
      select: { id: true, ownerId: true, estimateHours: true, dueDate: true, startDate: true, status: true, priority: true },
    }),
    ids.length === 0
      ? []
      : tx.$queryRaw<Array<{ owner_id: string; completed: number; on_time: number }>>`
          SELECT owner_id, count(*)::int AS completed,
                 count(*) FILTER (WHERE (completed_at AT TIME ZONE ${settings.timeZone})::date <= due_date)::int AS on_time
            FROM app.task
           WHERE owner_id = ANY(${ids}::uuid[]) AND status = 'done' AND due_date IS NOT NULL AND completed_at >= ${yearAgo}
           GROUP BY owner_id`,
    ids.length === 0
      ? []
      : tx.$queryRaw<Array<{ owner_id: string; control_id: string; domain_id: string | null; done: boolean }>>`
          SELECT DISTINCT t.owner_id, t.control_id, c.domain_id, t.status = 'done' AS done
            FROM app.task t LEFT JOIN app.control c ON c.id = t.control_id
           WHERE t.owner_id = ANY(${ids}::uuid[]) AND t.status <> 'cancelled' AND t.control_id IS NOT NULL`,
    tx.task.groupBy({ by: ["reviewerId"], where: { reviewerId: { in: ids }, status: { in: [...OPEN_TASK_STATUSES] } }, _count: true }),
  ]);
  const reviewLoadOf = new Map(reviewing.map((r) => [r.reviewerId!, r._count]));
  const byOwner = <T,>(rows: T[], owner: (row: T) => string | null) => {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      const key = owner(row);
      if (key) map.set(key, [...(map.get(key) ?? []), row]);
    }
    return map;
  };
  const openOf = byOwner(open, (t) => t.ownerId);
  const recordOf = new Map(record.map((r) => [r.owner_id, r]));
  const workedOf = byOwner(worked, (w) => w.owner_id);
  return pool.map(({ m, subject }) => {
    const mine = openOf.get(m.id) ?? [];
    const history = workedOf.get(m.id) ?? [];
    const domainRoles = m.roleAssignments.filter((a) => a.role.key === "domain_owner");
    return {
      membershipId: m.id,
      name: m.user.name,
      departmentId: m.departmentId,
      departmentName: (m.department?.name as LocalizedText | undefined) ?? null,
      subject,
      skills: Object.fromEntries(m.skills.map((s) => [s.skill.key, s.level])),
      certifications: m.certifications.filter((c) => !c.expiresAt || isoDate(c.expiresAt) >= today).map((c) => c.code),
      capacityHoursPerWeek: m.profile?.capacityHoursPerWeek ?? 40,
      availability: parseAvailability(m.profile?.availability),
      open: mine.map((t) => ({
        id: t.id,
        hours: t.estimateHours ?? DEFAULT_TASK_HOURS,
        overdue: !!t.dueDate && isoDate(t.dueDate) < today,
        inHorizon: !t.startDate || t.startDate <= horizonEnd,
        status: t.status as TaskStatus,
        priority: t.priority as TaskPriority,
        dueDate: t.dueDate ? isoDate(t.dueDate) : null,
      })),
      completed: recordOf.get(m.id)?.completed ?? 0,
      onTime: recordOf.get(m.id)?.on_time ?? 0,
      domainIds: [
        ...new Set([
          ...history.filter((h) => h.done && h.domain_id).map((h) => h.domain_id!),
          ...m.roleAssignments.filter((a) => a.scopeType === "domain" && a.scopeId).map((a) => a.scopeId!),
        ]),
      ],
      controlIds: [...new Set(history.map((h) => h.control_id))],
      domainOwnerOf: domainRoles.filter((a) => a.scopeType === "domain" && a.scopeId).map((a) => a.scopeId!),
      domainOwnerTenantWide: domainRoles.some((a) => a.scopeType === "tenant"),
      reviewLoad: reviewLoadOf.get(m.id) ?? 0,
    };
  });
}

function openHoursOf(member: WorkforceMember, excludeTaskId?: string): number {
  return member.open.filter((t) => t.inHorizon && t.id !== excludeTaskId).reduce((s, t) => s + t.hours, 0);
}

interface TaskContext {
  needs: TaskNeeds;
  resource: ResourceScope;
  controlOwnerId: string | null;
}

async function taskContext(tx: Tx, task: {
  id: string;
  controlId: string | null;
  estimateHours: number | null;
  reviewerId: string | null;
  startDate: Date | null;
  dueDate: Date | null;
}, resource: ResourceScope): Promise<TaskContext> {
  const status = task.controlId
    ? await tx.controlStatus.findFirst({ where: { controlId: task.controlId }, select: { requiredSkills: true, certifications: true, departmentId: true, ownerId: true } })
    : null;
  return {
    needs: {
      requiredSkills: parseRequiredSkills(status?.requiredSkills),
      certifications: status?.certifications ?? [],
      departmentId: status?.departmentId ?? null,
      domainId: resource.domainId ?? null,
      controlId: task.controlId,
      estimateHours: task.estimateHours,
      reviewerId: task.reviewerId,
      startDate: task.startDate ? isoDate(task.startDate) : null,
      dueDate: task.dueDate ? isoDate(task.dueDate) : null,
    },
    resource,
    controlOwnerId: status?.ownerId ?? null,
  };
}

function candidateOf(member: WorkforceMember, tc: TaskContext, excludeTaskId?: string, extraHours = 0): CandidateFacts {
  return {
    membershipId: member.membershipId,
    name: member.name,
    canExecute: can(member.subject, "task:execute", tc.resource),
    departmentId: member.departmentId,
    domainIds: member.domainIds,
    skills: member.skills,
    certifications: member.certifications,
    capacityHoursPerWeek: member.capacityHoursPerWeek,
    openHours: openHoursOf(member, excludeTaskId) + extraHours,
    completed: member.completed,
    onTime: member.onTime,
    knowsControl: !!tc.needs.controlId && member.controlIds.includes(tc.needs.controlId),
    availability: member.availability,
  };
}

function reviewersFor(workforce: WorkforceMember[], tc: TaskContext, ownerId: string | null, today: string): ReviewerSuggestion[] {
  return suggestReviewers(
    workforce.map((m) => ({
      membershipId: m.membershipId,
      name: m.name,
      canReview: can(m.subject, "evidence:approve", tc.resource) || can(m.subject, "task:update", tc.resource),
      isDomainOwner: m.domainOwnerTenantWide || (!!tc.needs.domainId && m.domainOwnerOf.includes(tc.needs.domainId)),
      ownsControl: !!tc.controlOwnerId && m.membershipId === tc.controlOwnerId,
      reviewLoad: m.reviewLoad,
      availability: m.availability,
    })),
    ownerId,
    { start: tc.needs.startDate, due: tc.needs.dueDate, today },
  );
}

// ---------------------------------------------------------------------------------------------
// Recommendation

export interface AssignmentRecommendation {
  taskId: string;
  policy: AssignmentPolicy;
  needs: { requiredSkills: TaskNeeds["requiredSkills"]; certifications: readonly string[]; estimateHours: number };
  top: ScoredCandidate[];
  /** Eligible people beyond the top three. */
  others: number;
  /** The same people, for choosing someone else (an override). */
  rest: Array<Pick<ScoredCandidate, "membershipId" | "name" | "score" | "loadAfter">>;
  excluded: ExcludedCandidate[];
  reviewers: ReviewerSuggestion[];
  current: { ownerId: string | null; reviewerId: string | null };
  canOverride: boolean;
}

async function rankFor(tx: Tx, ctx: RequestContext, taskId: string, now: Date) {
  const { task, actor, facts } = await taskAccess(tx, ctx, taskId);
  if (!canAssignTask(actor, facts)) throw new ForbiddenError("task:assign");
  const resource = taskResource(facts);
  const tc = await taskContext(tx, task, resource);
  const workforce = await loadWorkforce(tx, ctx.settings, now, { includeReviewers: true });
  const today = localDate(now, ctx.settings.timeZone);
  const policy = policyOf(ctx.settings);
  const executors = workforce.filter((m) => canInSomeScope(m.subject, "task:execute"));
  const ranking: Ranking = rankCandidates(tc.needs, executors.map((m) => candidateOf(m, tc, task.id)), policy, today);
  const reviewers = reviewersFor(workforce, tc, task.ownerId, today);
  return { task, resource, tc, ranking, reviewers, policy };
}

export async function recommendAssignment(ctx: RequestContext, taskId: string, now: Date = new Date()): Promise<AssignmentRecommendation> {
  return withContext(ctx, async (tx) => {
    const { task, resource, tc, ranking, reviewers, policy } = await rankFor(tx, ctx, taskId, now);
    return {
      taskId: task.id,
      policy,
      needs: {
        requiredSkills: tc.needs.requiredSkills,
        certifications: tc.needs.certifications,
        estimateHours: task.estimateHours ?? DEFAULT_TASK_HOURS,
      },
      top: ranking.ranked.slice(0, 3),
      others: Math.max(ranking.ranked.length - 3, 0),
      rest: ranking.ranked.slice(3).map((c) => ({ membershipId: c.membershipId, name: c.name, score: c.score, loadAfter: c.loadAfter })),
      excluded: ranking.excluded,
      reviewers,
      current: { ownerId: task.ownerId, reviewerId: task.reviewerId },
      canOverride: can(ctx.subject, "task:assign_override", resource),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Decision

export const DecisionSchema = z.object({
  kind: z.enum(["executor", "reviewer"]),
  chosenId: z.uuid(),
  reason: z.string().trim().max(2000).optional(),
});
export type DecisionInput = z.input<typeof DecisionSchema>;

export interface DecisionResult {
  decisionId: string;
  overridden: boolean;
  recommendedId: string | null;
}

/**
 * Assigns the task's executor or reviewer. Choosing the top recommendation is an acceptance;
 * anyone else is an override, which needs `task:assign_override` and a reason. People who may
 * not do the task at all (no permission, or its reviewer) cannot be chosen; leave and capacity
 * can be overridden. Every decision is kept with the candidates and policy it was made on.
 */
export async function decideAssignment(ctx: RequestContext, taskId: string, raw: DecisionInput, now: Date = new Date()): Promise<DecisionResult> {
  const input = DecisionSchema.parse(raw);
  if (!ctx.membershipId) throw new ForbiddenError("task:assign");
  const decidedById = ctx.membershipId;
  const reason = input.reason?.trim() || null;
  return withContext(ctx, async (tx) => {
    const { task, resource, ranking, reviewers, policy } = await rankFor(tx, ctx, taskId, now);
    const executor = input.kind === "executor";
    const recommendedId = executor ? (ranking.ranked[0]?.membershipId ?? null) : (reviewers[0]?.membershipId ?? null);
    const overridden = input.chosenId !== recommendedId;

    if (executor) {
      const excluded = ranking.excluded.find((e) => e.membershipId === input.chosenId);
      const eligible = ranking.ranked.some((r) => r.membershipId === input.chosenId);
      const absolute = excluded?.reasons.filter((r) => !OVERRIDABLE_EXCLUSIONS.includes(r)) ?? (eligible ? [] : ["no_permission"]);
      if (absolute.length) throw new ConflictError("This person cannot take the task", { code: "not_eligible", reasons: absolute });
    } else {
      const member = await tx.tenantMembership.findUnique({ where: { id: input.chosenId }, select: { status: true } });
      if (!member || member.status !== "active") throw new NotFoundError("Member");
      if (input.chosenId === task.ownerId) {
        throw new ConflictError("The owner cannot review their own task", { code: "not_eligible", reasons: ["is_owner"] });
      }
    }
    if (overridden) {
      if (!can(ctx.subject, "task:assign_override", resource)) throw new ForbiddenError("task:assign_override");
      if (!reason || reason.length < REASON_MIN_LENGTH) {
        throw new ValidationError(`Give a reason of at least ${REASON_MIN_LENGTH} characters for choosing someone else`, { field: "reason" });
      }
      await setAuditReason(tx, reason);
    }

    await setAssignee(tx, ctx, task.id, executor ? "owner" : "reviewer", input.chosenId);
    const decisionId = newId();
    await tx.assignmentDecision.create({
      data: {
        id: decisionId,
        tenantId: ctx.tenantId,
        taskId: task.id,
        kind: input.kind,
        candidates: (executor
          ? {
              ranked: ranking.ranked.slice(0, 10).map((r) => ({
                membershipId: r.membershipId,
                name: r.name,
                score: r.score,
                loadAfter: r.loadAfter,
                breakdown: r.breakdown,
              })),
              excluded: ranking.excluded.map((e) => ({ membershipId: e.membershipId, name: e.name, reasons: e.reasons })),
            }
          : { reviewers: reviewers.map((r) => ({ ...r })) }) as unknown as Prisma.InputJsonValue,
        policy: { ...policy, weights: { ...policy.weights } },
        recommendedId,
        chosenId: input.chosenId,
        overridden,
        reason: overridden ? reason : (reason ?? null),
        decidedById,
      },
    });
    return { decisionId, overridden, recommendedId };
  });
}

export interface DecisionRow {
  id: string;
  task: { id: string; ref: string; title: LocalizedText };
  kind: "executor" | "reviewer";
  chosen: string;
  recommended: string | null;
  overridden: boolean;
  reason: string | null;
  decidedBy: string;
  createdAt: Date;
}

/** Recent assignment decisions, overrides first if asked (PMO review). */
export async function assignmentDecisions(ctx: RequestContext, options: { overridesOnly?: boolean; limit?: number } = {}): Promise<DecisionRow[]> {
  if (!canInSomeScope(ctx.subject, "task:assign")) throw new ForbiddenError("task:assign");
  return withContext(ctx, async (tx) => {
    const rows = await tx.assignmentDecision.findMany({
      where: options.overridesOnly ? { overridden: true } : {},
      orderBy: { createdAt: "desc" },
      take: Math.min(options.limit ?? 50, 200),
      include: { task: { select: { id: true, number: true, title: true } } },
    });
    const names = await membershipNames(tx, rows.flatMap((r) => [r.chosenId, r.recommendedId, r.decidedById]));
    return rows.map((r) => ({
      id: r.id,
      task: { id: r.task.id, ref: taskRef(r.task.number), title: r.task.title as LocalizedText },
      kind: r.kind as "executor" | "reviewer",
      chosen: names.get(r.chosenId) ?? "—",
      recommended: r.recommendedId ? (names.get(r.recommendedId) ?? "—") : null,
      overridden: r.overridden,
      reason: r.reason,
      decidedBy: names.get(r.decidedById) ?? "—",
      createdAt: r.createdAt,
    }));
  });
}

// ---------------------------------------------------------------------------------------------
// Team health

export interface MemberHealth {
  membershipId: string;
  name: string;
  department: LocalizedText | null;
  capacityHoursPerWeek: number;
  openTasks: number;
  openHours: number;
  overdue: number;
  load: number;
  history: Array<{ weekStart: string; load: number }>;
  flags: HealthFlag[];
  onLeave: boolean;
}

export interface RebalanceSuggestion {
  task: { id: string; ref: string; title: LocalizedText; priority: TaskPriority; dueDate: string | null };
  from: { id: string; name: string; load: number };
  to: { id: string; name: string; loadAfter: number; score: number };
}

export interface TeamHealth {
  weekStart: string;
  thresholds: TenantSettings["teamHealth"];
  members: MemberHealth[];
  counts: Record<HealthFlag, number>;
  suggestions: RebalanceSuggestion[];
}

const PRIORITY_ORDER: Record<TaskPriority, number> = { low: 0, medium: 1, high: 2, critical: 3 };

/**
 * Load, overdue work and flags per person, and suggestions that move not-yet-started work from
 * overloaded people to the best-ranked colleague with headroom.
 */
export async function teamHealth(ctx: RequestContext, options: { groupId?: string; now?: Date } = {}): Promise<TeamHealth> {
  if (!canInSomeScope(ctx.subject, "task:assign")) throw new ForbiddenError("task:assign");
  const now = options.now ?? new Date();
  return withContext(ctx, async (tx) => {
    const settings = ctx.settings;
    const policy = policyOf(settings);
    const today = localDate(now, settings.timeZone);
    const thisWeek = weekStart(today);
    let workforce = (await loadWorkforce(tx, settings, now)).filter((m) => canInSomeScope(m.subject, "task:execute"));
    if (options.groupId) {
      const members = await tx.groupMember.findMany({ where: { groupId: options.groupId }, select: { membershipId: true } });
      const inGroup = new Set(members.map((m) => m.membershipId));
      workforce = workforce.filter((m) => inGroup.has(m.membershipId));
    }
    const since = new Date(`${thisWeek}T00:00:00Z`).getTime() - (settings.teamHealth.burnoutWeeks + 3) * 7 * DAY;
    const snapshots = await tx.workloadSnapshot.findMany({
      where: { membershipId: { in: workforce.map((m) => m.membershipId) }, weekStart: { gte: new Date(since) } },
      orderBy: { weekStart: "asc" },
    });

    const members: MemberHealth[] = workforce.map((m) => {
      const openHours = openHoursOf(m);
      const load = Math.round(loadIndex(openHours, m.capacityHoursPerWeek, policy.horizonWeeks) * 100) / 100;
      const overdue = m.open.filter((t) => t.overdue).length;
      const history = snapshots
        .filter((s) => s.membershipId === m.membershipId && isoDate(s.weekStart) < thisWeek)
        .map((s) => ({ weekStart: isoDate(s.weekStart), load: Math.round(s.loadIndex * 100) / 100 }));
      history.push({ weekStart: thisWeek, load });
      return {
        membershipId: m.membershipId,
        name: m.name,
        department: m.departmentName,
        capacityHoursPerWeek: m.capacityHoursPerWeek,
        openTasks: m.open.length,
        openHours,
        overdue,
        load,
        history,
        flags: healthFlags(load, overdue, history.map((h) => h.load), settings.teamHealth),
        onLeave: m.availability.some((a) => a.from <= today && a.to >= today),
      };
    });

    // Rebalancing: from each overloaded person, offer their not-started work, lowest priority and
    // latest due first, to the top-ranked colleague who stays under the overload line.
    const suggestions: RebalanceSuggestion[] = [];
    const extra = new Map<string, number>();
    const byId = new Map(workforce.map((m) => [m.membershipId, m]));
    const overloaded = members.filter((m) => m.flags.includes("overloaded")).sort((a, b) => b.load - a.load);
    for (const person of overloaded) {
      const m = byId.get(person.membershipId)!;
      let hours = openHoursOf(m);
      const movable = m.open
        .filter((t) => t.status === "todo" || t.status === "backlog")
        .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || (b.dueDate ?? "").localeCompare(a.dueDate ?? ""));
      for (const open of movable) {
        if (suggestions.length >= 10) break;
        if (loadIndex(hours, m.capacityHoursPerWeek, policy.horizonWeeks) < settings.teamHealth.overloaded) break;
        const task = await tx.task.findUnique({
          where: { id: open.id },
          select: { id: true, number: true, title: true, priority: true, controlId: true, estimateHours: true, reviewerId: true, startDate: true, dueDate: true, frameworkId: true, groupId: true, control: { select: { domainId: true } } },
        });
        if (!task) continue;
        const tc = await taskContext(tx, task, {
          frameworkId: task.frameworkId,
          domainId: task.control?.domainId ?? null,
          groupIds: task.groupId ? [task.groupId] : [],
        });
        const others = workforce.filter((w) => w.membershipId !== m.membershipId);
        const ranked = rankCandidates(
          tc.needs,
          others.map((w) => candidateOf(w, tc, undefined, extra.get(w.membershipId) ?? 0)),
          { ...policy, capacityCap: Math.min(policy.capacityCap, settings.teamHealth.overloaded) },
          today,
        ).ranked;
        const best = ranked[0];
        if (!best) continue;
        suggestions.push({
          task: { id: task.id, ref: taskRef(task.number), title: task.title as LocalizedText, priority: task.priority as TaskPriority, dueDate: open.dueDate },
          from: { id: m.membershipId, name: m.name, load: person.load },
          to: { id: best.membershipId, name: best.name, loadAfter: best.loadAfter, score: best.score },
        });
        extra.set(best.membershipId, (extra.get(best.membershipId) ?? 0) + open.hours);
        hours -= open.hours;
      }
    }

    const counts = { overloaded: 0, burnout_risk: 0, overdue: 0, idle: 0 } as Record<HealthFlag, number>;
    for (const m of members) for (const f of m.flags) counts[f] += 1;
    members.sort((a, b) => b.load - a.load || a.name.localeCompare(b.name));
    return { weekStart: thisWeek, thresholds: settings.teamHealth, members, counts, suggestions };
  });
}

/** Weekly job: records each person's load index for the week, for burnout trends. */
export async function snapshotWorkload(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
      const settings = parseTenantSettings(tenant?.settings);
      const week = weekStart(localDate(now, settings.timeZone));
      const workforce = (await loadWorkforce(tx, settings, now)).filter((m) => canInSomeScope(m.subject, "task:execute"));
      for (const m of workforce) {
        const openHours = openHoursOf(m);
        const data = {
          loadIndex: loadIndex(openHours, m.capacityHoursPerWeek, settings.assignment.horizonWeeks),
          openHours,
          overdueCount: m.open.filter((t) => t.overdue).length,
        };
        await tx.workloadSnapshot.upsert({
          where: { membershipId_weekStart: { membershipId: m.membershipId, weekStart: new Date(`${week}T00:00:00Z`) } },
          create: { tenantId, membershipId: m.membershipId, weekStart: new Date(`${week}T00:00:00Z`), ...data },
          update: data,
        });
      }
      return workforce.length;
    },
    { timeoutMs: 120_000 },
  );
}
