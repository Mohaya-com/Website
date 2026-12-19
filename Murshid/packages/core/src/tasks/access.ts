import { can, canInSomeScope, scopesFor, transitionActor, type ResourceScope, type Subject, type TaskStatus } from "@murshid/shared";

/**
 * Who may see and change a task. Pure: the service loads the facts once per task.
 *
 * - Seeing: `task:read` in the task's scope (framework, domain, owner's department, group), or
 *   being involved: owner, reviewer, on the RACI, mentioned, or a member of the task's group.
 * - Executor moves (start, hand in, block): the owner with `task:execute`, or a manager.
 * - Everything else: `task:update` in scope; the reviewer may also decide a task in review.
 */

export interface TaskFacts {
  frameworkId: string | null;
  domainId: string | null;
  groupId: string | null;
  ownerId: string | null;
  reviewerId: string | null;
  ownerDepartmentId: string | null;
  raciIds: readonly string[];
  /** People mentioned in the task's comments: a mention brings someone in. */
  mentionedIds: readonly string[];
}

export interface Actor {
  subject: Subject;
  membershipId: string | null;
  /** Groups the actor belongs to. */
  groupIds: readonly string[];
}

export function taskResource(f: TaskFacts): ResourceScope {
  return {
    frameworkId: f.frameworkId,
    domainId: f.domainId,
    departmentId: f.ownerDepartmentId,
    groupIds: f.groupId ? [f.groupId] : [],
  };
}

export function isInvolved(actor: Actor, f: TaskFacts): boolean {
  const me = actor.membershipId;
  if (!me) return false;
  return (
    f.ownerId === me ||
    f.reviewerId === me ||
    f.raciIds.includes(me) ||
    f.mentionedIds.includes(me) ||
    (!!f.groupId && actor.groupIds.includes(f.groupId))
  );
}

export function canReadTask(actor: Actor, f: TaskFacts): boolean {
  return can(actor.subject, "task:read", taskResource(f)) || isInvolved(actor, f);
}

export function canManageTask(actor: Actor, f: TaskFacts): boolean {
  return can(actor.subject, "task:update", taskResource(f));
}

export function canAssignTask(actor: Actor, f: TaskFacts): boolean {
  return can(actor.subject, "task:assign", taskResource(f));
}

/** Whether the actor may make this move (the transition's own guards are checked separately). */
export function canMoveTask(actor: Actor, f: TaskFacts, from: TaskStatus, to: TaskStatus): boolean {
  if (canManageTask(actor, f)) return true;
  const me = actor.membershipId;
  if (!me) return false;
  if (transitionActor(from, to) === "executor") {
    return f.ownerId === me && can(actor.subject, "task:execute", taskResource(f));
  }
  return from === "in_review" && f.reviewerId === me && (to === "done" || to === "in_progress");
}

/**
 * Whether the actor may attach evidence to the task: its owner or a manager, holding
 * `evidence:submit` (executors usually hold it tenant-wide, scoped to their own tasks here).
 */
export function canSubmitTaskEvidence(actor: Actor, f: TaskFacts): boolean {
  const me = actor.membershipId;
  if (!me) return false;
  return (f.ownerId === me || canManageTask(actor, f)) && canInSomeScope(actor.subject, "evidence:submit");
}

/** Whether a group member may take an unowned task of their group. */
export function canClaimTask(actor: Actor, f: TaskFacts): boolean {
  return (
    !f.ownerId &&
    !!f.groupId &&
    !!actor.membershipId &&
    actor.groupIds.includes(f.groupId) &&
    f.reviewerId !== actor.membershipId &&
    can(actor.subject, "task:execute", taskResource(f))
  );
}

/** The scoped part of a task list filter, as plain id lists for the query builder. */
export interface VisibilityFilter {
  all: boolean;
  frameworkIds: string[];
  domainIds: string[];
  departmentIds: string[];
  groupIds: string[];
  membershipId: string | null;
  memberOfGroupIds: string[];
}

export function visibilityFilter(actor: Actor): VisibilityFilter {
  const s = scopesFor(actor.subject, "task:read");
  return {
    all: s.tenantWide,
    frameworkIds: s.frameworkIds,
    domainIds: s.domainIds,
    departmentIds: s.departmentIds,
    groupIds: s.groupIds,
    membershipId: actor.membershipId,
    memberOfGroupIds: [...actor.groupIds],
  };
}
