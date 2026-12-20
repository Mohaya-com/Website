import { Prisma, withTenant, type Tx } from "@murshid/db";
import {
  addDays,
  DEPLOYMENT_STATUSES,
  isoDate,
  itsmRef,
  localDate,
  newId,
  PATCH_SEVERITIES,
  patchCoverage,
  type DeploymentStatus,
  type PatchSeverity,
  type PatchStatus,
  type RecordFacts,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { enforceSod } from "../sod";
import { nextNumbers } from "../tasks";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import { activityOf, logActivity, namesFor, OptionalTextSchema, ReasonSchema, requireMember, systemContext, tenantSettings, type ActivityView } from "./common";

/**
 * Releases and patches (PLAN 4.5). A patch's target date comes from the tenant's severity
 * policy; its deployment is tracked per CI; an exception needs an approver who did not ask for
 * it, and lapses on its expiry date. Releases group changes.
 */

type PatchRow = Prisma.PatchGetPayload<object>;

export function patchFacts(p: Pick<PatchRow, "severity" | "status">, overdue: boolean): RecordFacts {
  return { severity: p.severity, status: p.status, overdue };
}

function dateOnly(d: Date): string {
  return isoDate(d);
}

/** Whether a patch is past its target without being completed (on `today`, a local date). */
export function isOverdue(p: Pick<PatchRow, "status" | "targetDate" | "completedAt">, today: string): boolean {
  if (p.status === "cancelled" || p.status === "exception") return false;
  if (p.completedAt) return dateOnly(p.completedAt) > dateOnly(p.targetDate);
  return today > dateOnly(p.targetDate);
}

// ─── Patches ─────────────────────────────────────────────────────────────────

const PatchInputSchema = z.object({
  reference: z.string().trim().min(3).max(60),
  title: z.string().trim().min(3).max(300),
  vendor: z.string().trim().min(1).max(100),
  product: z.string().trim().max(100).nullable().default(null),
  severity: z.enum(PATCH_SEVERITIES),
  releasedAt: z.iso.date(),
  /** Set by hand only to tighten the policy's target. */
  targetDate: z.iso.date().nullable().default(null),
  ownerId: z.uuid().nullable().default(null),
  ciIds: z.array(z.uuid()).max(500).default([]),
});
export type PatchInput = z.input<typeof PatchInputSchema>;

async function lockPatch(tx: Tx, id: string): Promise<PatchRow> {
  await tx.$queryRaw`SELECT id FROM app.patch WHERE id = ${id}::uuid FOR UPDATE`;
  const row = await tx.patch.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Patch");
  return row;
}

async function today(tx: Tx, tenantId: string, at: Date): Promise<string> {
  return localDate(at, (await tenantSettings(tx, tenantId)).timeZone);
}

async function retag(tx: Tx, tenantId: string, row: PatchRow, at: Date): Promise<void> {
  await tagByRules(tx, tenantId, "patch", row.id, patchFacts(row, isOverdue(row, await today(tx, tenantId, at))));
}

/** Records a vendor patch and the CIs it applies to. */
export async function createPatch(ctx: RequestContext, raw: PatchInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.change:manage");
  const input = PatchInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await requireMember(tx, input.ownerId, "ownerId");
    const settings = await tenantSettings(tx, ctx.tenantId);
    const policyTarget = addDays(input.releasedAt, settings.itsm.patchTargetDays[input.severity]);
    if (input.targetDate && input.targetDate > policyTarget)
      throw new ValidationError("The target can't be later than the severity policy allows", { field: "targetDate" });
    if (input.targetDate && input.targetDate < input.releasedAt) throw new ValidationError("The target is before the release date", { field: "targetDate" });
    const cis = [...new Set(input.ciIds)];
    if (cis.length && (await tx.configurationItem.count({ where: { id: { in: cis } } })) !== cis.length)
      throw new ValidationError("Unknown configuration item", { field: "ciIds" });
    const number = await nextNumbers(tx, ctx.tenantId, "patch");
    const row = await tx.patch.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        number,
        reference: input.reference,
        title: input.title,
        vendor: input.vendor,
        product: input.product,
        severity: input.severity,
        releasedAt: new Date(`${input.releasedAt}T00:00:00Z`),
        targetDate: new Date(`${input.targetDate ?? policyTarget}T00:00:00Z`),
        ownerId: input.ownerId,
        createdById: ctx.membershipId ?? null,
        createdAt: at,
      },
    });
    if (cis.length) await tx.patchDeployment.createMany({ data: cis.map((ciId) => ({ id: newId(), tenantId: ctx.tenantId, patchId: row.id, ciId })) });
    await logActivity(tx, ctx.tenantId, { recordType: "patch", recordId: row.id, kind: "status", data: { to: "open" }, authorId: ctx.membershipId, at });
    await retag(tx, ctx.tenantId, row, at);
    return { id: row.id, number };
  });
}

/** Adds CIs to a patch's scope. */
export async function addPatchTargets(ctx: RequestContext, id: string, ciIds: string[]): Promise<number> {
  requirePermission(ctx, "itsm.change:manage");
  const ids = z.array(z.uuid()).min(1).max(500).parse(ciIds);
  return withContext(ctx, async (tx) => {
    const p = await lockPatch(tx, id);
    if (p.status === "completed" || p.status === "cancelled") throw new ConflictError("This patch is closed");
    if ((await tx.configurationItem.count({ where: { id: { in: ids } } })) !== new Set(ids).size)
      throw new ValidationError("Unknown configuration item", { field: "ciIds" });
    const { count } = await tx.patchDeployment.createMany({
      data: ids.map((ciId) => ({ id: newId(), tenantId: ctx.tenantId, patchId: id, ciId })),
      skipDuplicates: true,
    });
    return count;
  });
}

const DeploymentSchema = z.object({
  status: z.enum(DEPLOYMENT_STATUSES),
  changeId: z.uuid().nullable().default(null),
  notes: z.string().trim().max(2000).nullable().default(null),
});

/**
 * Records a deployment result on one CI. The patch moves to in progress on the first result and
 * completes when every in-scope CI is deployed.
 */
export async function recordDeployment(
  ctx: RequestContext,
  patchId: string,
  ciId: string,
  raw: z.input<typeof DeploymentSchema>,
  at: Date = new Date(),
): Promise<PatchStatus> {
  requirePermission(ctx, "itsm.change:manage");
  const input = DeploymentSchema.parse(raw);
  if (input.status === "excepted") throw new ValidationError("Use a patch exception to except CIs", { field: "status" });
  return withContext(ctx, async (tx) => {
    const p = await lockPatch(tx, patchId);
    if (p.status === "completed" || p.status === "cancelled") throw new ConflictError("This patch is closed");
    const dep = await tx.patchDeployment.findUnique({ where: { patchId_ciId: { patchId, ciId } } });
    if (!dep) throw new NotFoundError("Patch deployment");
    if (input.changeId && !(await tx.changeRequest.findUnique({ where: { id: input.changeId }, select: { id: true } })))
      throw new ValidationError("Unknown change", { field: "changeId" });
    await tx.patchDeployment.update({
      where: { id: dep.id },
      data: { status: input.status, deployedAt: input.status === "deployed" ? at : null, changeId: input.changeId, notes: input.notes },
    });
    const all = await tx.patchDeployment.findMany({ where: { patchId }, select: { status: true, deployedAt: true } });
    const cov = patchCoverage(all.map((d) => d.status as DeploymentStatus));
    let status = p.status as PatchStatus;
    let completedAt: Date | null = null;
    if (cov.inScope > 0 && cov.deployed === cov.inScope) {
      status = "completed";
      completedAt = new Date(Math.max(...all.filter((d) => d.deployedAt).map((d) => d.deployedAt!.getTime())));
    } else if (status === "open") status = "in_progress";
    const row = await tx.patch.update({ where: { id: patchId }, data: { status, ...(completedAt ? { completedAt } : {}) } });
    await logActivity(tx, ctx.tenantId, {
      recordType: "patch",
      recordId: patchId,
      kind: "update",
      body: input.notes,
      data: { ciId, deployment: input.status, ...(status !== p.status ? { from: p.status, to: status } : {}) },
      authorId: ctx.membershipId,
      at,
    });
    await retag(tx, ctx.tenantId, row, at);
    return status;
  });
}

const ExceptionRequestSchema = z.object({ reason: ReasonSchema, expiresAt: z.iso.date() });

/** Asks for a time-boxed exception (the patch can't be applied yet: vendor issue, freeze…). */
export async function requestPatchException(ctx: RequestContext, id: string, raw: z.input<typeof ExceptionRequestSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:manage");
  const input = ExceptionRequestSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const p = await lockPatch(tx, id);
    if (p.status !== "open" && p.status !== "in_progress") throw new ConflictError("Only an open patch can get an exception");
    if (p.exceptionReason && !p.exceptionApprovedById) throw new ConflictError("An exception is already waiting for approval");
    const day = await today(tx, ctx.tenantId, at);
    if (input.expiresAt <= day) throw new ValidationError("The expiry must be in the future", { field: "expiresAt" });
    if (input.expiresAt > addDays(day, 180)) throw new ValidationError("An exception lasts at most 180 days", { field: "expiresAt" });
    await tx.patch.update({
      where: { id },
      data: { exceptionReason: input.reason, exceptionExpiresAt: new Date(`${input.expiresAt}T00:00:00Z`), exceptionApprovedById: null },
    });
    await logActivity(tx, ctx.tenantId, { recordType: "patch", recordId: id, kind: "exception_requested", body: input.reason, data: { expiresAt: input.expiresAt }, authorId: ctx.membershipId, at });
  });
}

const ExceptionDecisionSchema = z.object({ approve: z.boolean(), reason: z.string().trim().max(2000).default("") });

/** Approves or rejects a pending exception. The person who asked for it can't decide it. */
export async function decidePatchException(ctx: RequestContext, id: string, raw: z.input<typeof ExceptionDecisionSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:approve");
  const input = ExceptionDecisionSchema.parse(raw);
  if (!input.approve && input.reason.length < 10) throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
  await withContext(
    ctx,
    async (tx) => {
      const p = await lockPatch(tx, id);
      if (!p.exceptionReason || p.exceptionApprovedById || (p.status !== "open" && p.status !== "in_progress"))
        throw new ConflictError("No exception is waiting for approval");
      const asked = await tx.itsmActivity.findFirst({ where: { recordType: "patch", recordId: id, kind: "exception_requested" }, orderBy: { createdAt: "desc" } });
      if (asked?.authorId)
        await enforceSod(tx, ctx, { rule: "approval_requester_approver", conflictingIds: [asked.authorId], entityType: "patch", entityId: id });
      if (input.approve) {
        const row = await tx.patch.update({ where: { id }, data: { status: "exception", exceptionApprovedById: ctx.membershipId ?? null } });
        await tx.patchDeployment.updateMany({ where: { patchId: id, status: { in: ["pending", "failed"] } }, data: { status: "excepted" } });
        await retag(tx, ctx.tenantId, row, at);
      } else {
        await tx.patch.update({ where: { id }, data: { exceptionReason: null, exceptionExpiresAt: null } });
      }
      await logActivity(tx, ctx.tenantId, {
        recordType: "patch",
        recordId: id,
        kind: input.approve ? "exception_approved" : "exception_rejected",
        body: input.reason || null,
        data: input.approve ? { from: p.status, to: "exception" } : null,
        authorId: ctx.membershipId,
        at,
      });
    },
    { reason: "Patch exception decision" },
  );
}

const CancelSchema = z.object({ reason: ReasonSchema });

export async function cancelPatch(ctx: RequestContext, id: string, raw: z.input<typeof CancelSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:manage");
  const input = CancelSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const p = await lockPatch(tx, id);
    if (p.status === "completed" || p.status === "cancelled") throw new ConflictError("This patch is closed");
    const row = await tx.patch.update({ where: { id }, data: { status: "cancelled" } });
    await logActivity(tx, ctx.tenantId, { recordType: "patch", recordId: id, kind: "status", body: input.reason, data: { from: p.status, to: "cancelled" }, authorId: ctx.membershipId, at });
    await retag(tx, ctx.tenantId, row, at);
  });
}

/** Ends exceptions past their expiry: the patch is open again and its CIs pending. */
export async function sweepPatches(tenantId: string, now: Date = new Date()): Promise<number> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const day = await today(tx, tenantId, now);
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.patch WHERE status = 'exception' AND exception_expires_at < ${day}::date
         LIMIT 200 FOR UPDATE SKIP LOCKED`;
      for (const { id } of due) {
        await tx.patchDeployment.updateMany({ where: { patchId: id, status: "excepted" }, data: { status: "pending" } });
        const deps = await tx.patchDeployment.count({ where: { patchId: id, status: "deployed" } });
        const row = await tx.patch.update({
          where: { id },
          data: { status: deps ? "in_progress" : "open", exceptionReason: null, exceptionApprovedById: null, exceptionExpiresAt: null },
        });
        await logActivity(tx, tenantId, { recordType: "patch", recordId: id, kind: "status", data: { from: "exception", to: row.status, auto: true, reason: "exception_expired" }, at: now });
        await retag(tx, tenantId, row, now);
      }
      return due.length;
    },
    { timeoutMs: 60_000 },
  );
}

export interface PatchListItem {
  id: string;
  ref: string;
  reference: string;
  title: string;
  vendor: string;
  severity: PatchSeverity;
  status: PatchStatus;
  releasedAt: string;
  targetDate: string;
  overdue: boolean;
  exceptionPending: boolean;
  deployed: number;
  inScope: number;
}

export interface PatchFilter {
  status?: PatchStatus | "open";
  severity?: PatchSeverity;
  overdue?: boolean;
  q?: string;
}

export async function listPatches(ctx: RequestContext, filter: PatchFilter = {}, now: Date = new Date()): Promise<PatchListItem[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const day = await today(tx, ctx.tenantId, now);
    const rows = await tx.patch.findMany({
      where: {
        ...(filter.status === "open" ? { status: { in: ["open", "in_progress"] } } : filter.status ? { status: filter.status } : {}),
        ...(filter.severity ? { severity: filter.severity } : {}),
        ...(filter.q
          ? { OR: [{ reference: { contains: filter.q, mode: "insensitive" } }, { title: { contains: filter.q, mode: "insensitive" } }, { vendor: { contains: filter.q, mode: "insensitive" } }] }
          : {}),
      },
      include: { deployments: { select: { status: true } } },
      orderBy: [{ targetDate: "asc" }, { number: "asc" }],
      take: 500,
    });
    const items = rows.map((p) => {
      const cov = patchCoverage(p.deployments.map((d) => d.status as DeploymentStatus));
      return {
        id: p.id,
        ref: itsmRef("patch", p.number),
        reference: p.reference,
        title: p.title,
        vendor: p.vendor,
        severity: p.severity as PatchSeverity,
        status: p.status as PatchStatus,
        releasedAt: dateOnly(p.releasedAt),
        targetDate: dateOnly(p.targetDate),
        overdue: isOverdue(p, day),
        exceptionPending: !!p.exceptionReason && !p.exceptionApprovedById,
        deployed: cov.deployed,
        inScope: cov.inScope,
      };
    });
    return filter.overdue === undefined ? items : items.filter((i) => i.overdue === filter.overdue);
  });
}

export interface PatchDetail extends PatchListItem {
  product: string | null;
  ownerId: string | null;
  ownerName: string | null;
  completedAt: string | null;
  exception: { reason: string; expiresAt: string | null; approvedByName: string | null; requestedById: string | null } | null;
  deployments: Array<{ ciId: string; ciName: string; ciClass: string; environment: string; status: DeploymentStatus; deployedAt: string | null; changeId: string | null; notes: string | null }>;
  activity: ActivityView[];
  tags: ControlTagView[];
  can: { manage: boolean; decideException: boolean };
}

export async function getPatch(ctx: RequestContext, id: string, now: Date = new Date()): Promise<PatchDetail> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const p = await tx.patch.findUnique({ where: { id }, include: { deployments: { include: { ci: { select: { name: true, ciClass: true, environment: true } } } } } });
    if (!p) throw new NotFoundError("Patch");
    const day = await today(tx, ctx.tenantId, now);
    const [activity, tags] = await Promise.all([activityOf(tx, "patch", id), tagsOf(tx, "patch", id)]);
    const asked = [...activity].reverse().find((a) => a.kind === "exception_requested");
    const { people } = await namesFor(tx, [p.ownerId, p.exceptionApprovedById], []);
    const cov = patchCoverage(p.deployments.map((d) => d.status as DeploymentStatus));
    const pending = !!p.exceptionReason && !p.exceptionApprovedById;
    return {
      id: p.id,
      ref: itsmRef("patch", p.number),
      reference: p.reference,
      title: p.title,
      vendor: p.vendor,
      product: p.product,
      severity: p.severity as PatchSeverity,
      status: p.status as PatchStatus,
      releasedAt: dateOnly(p.releasedAt),
      targetDate: dateOnly(p.targetDate),
      overdue: isOverdue(p, day),
      exceptionPending: pending,
      deployed: cov.deployed,
      inScope: cov.inScope,
      ownerId: p.ownerId,
      ownerName: p.ownerId ? (people.get(p.ownerId) ?? null) : null,
      completedAt: p.completedAt?.toISOString() ?? null,
      exception: p.exceptionReason
        ? {
            reason: p.exceptionReason,
            expiresAt: p.exceptionExpiresAt ? dateOnly(p.exceptionExpiresAt) : null,
            approvedByName: p.exceptionApprovedById ? (people.get(p.exceptionApprovedById) ?? null) : null,
            requestedById: asked?.authorId ?? null,
          }
        : null,
      deployments: p.deployments
        .map((d) => ({
          ciId: d.ciId,
          ciName: d.ci.name,
          ciClass: d.ci.ciClass,
          environment: d.ci.environment,
          status: d.status as DeploymentStatus,
          deployedAt: d.deployedAt?.toISOString() ?? null,
          changeId: d.changeId,
          notes: d.notes,
        }))
        .sort((a, b) => a.ciName.localeCompare(b.ciName)),
      activity,
      tags,
      can: {
        manage: hasPermission(ctx, "itsm.change:manage"),
        decideException: pending && hasPermission(ctx, "itsm.change:approve") && asked?.authorId !== ctx.membershipId,
      },
    };
  });
}

export interface CoverageRow {
  severity: PatchSeverity;
  patches: number;
  completed: number;
  withinTarget: number;
  overdue: number;
  exceptions: number;
  /** Deployed share of in-scope CI deployments. */
  coverage: number | null;
  /** Mean days from release to completion, for completed patches. */
  meanDaysToPatch: number | null;
}

/** Patch compliance by severity for patches released in [from, to] (local dates, inclusive). */
export async function patchCoverageReport(ctx: RequestContext, from: string, to: string, now: Date = new Date()): Promise<CoverageRow[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const day = await today(tx, ctx.tenantId, now);
    const rows = await tx.patch.findMany({
      where: { releasedAt: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) }, status: { not: "cancelled" } },
      include: { deployments: { select: { status: true } } },
    });
    return PATCH_SEVERITIES.map((severity) => {
      const set = rows.filter((r) => r.severity === severity);
      const completed = set.filter((r) => r.completedAt);
      const deps = set.flatMap((r) => r.deployments.map((d) => d.status as DeploymentStatus));
      const days = completed.map((r) => (r.completedAt!.getTime() - r.releasedAt.getTime()) / 86_400_000);
      return {
        severity,
        patches: set.length,
        completed: completed.length,
        withinTarget: completed.filter((r) => dateOnly(r.completedAt!) <= dateOnly(r.targetDate)).length,
        overdue: set.filter((r) => isOverdue(r, day)).length,
        exceptions: set.filter((r) => r.status === "exception").length,
        coverage: patchCoverage(deps).share,
        meanDaysToPatch: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
      };
    });
  });
}

// ─── Releases ────────────────────────────────────────────────────────────────

export const RELEASE_STATUSES = ["planned", "in_progress", "deployed", "cancelled"] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

const ReleaseInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  version: z.string().trim().min(1).max(40),
  description: OptionalTextSchema,
  plannedDate: z.iso.date().nullable().default(null),
  ownerId: z.uuid().nullable().default(null),
});
export type ReleaseInput = z.input<typeof ReleaseInputSchema>;

export async function saveRelease(ctx: RequestContext, id: string | null, raw: ReleaseInput): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.change:manage");
  const input = ReleaseInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await requireMember(tx, input.ownerId, "ownerId");
    const data = { ...input, plannedDate: input.plannedDate ? new Date(`${input.plannedDate}T00:00:00Z`) : null };
    if (id) {
      const r = await tx.release.findUnique({ where: { id } });
      if (!r) throw new NotFoundError("Release");
      if (r.status === "deployed" || r.status === "cancelled") throw new ConflictError("This release is closed");
      await tx.release.update({ where: { id }, data });
      return { id, number: r.number };
    }
    const number = await nextNumbers(tx, ctx.tenantId, "release");
    const row = await tx.release.create({ data: { id: newId(), tenantId: ctx.tenantId, number, ...data } });
    await logActivity(tx, ctx.tenantId, { recordType: "release", recordId: row.id, kind: "status", data: { to: "planned" }, authorId: ctx.membershipId });
    return { id: row.id, number };
  });
}

const ReleaseMoveSchema = z.object({ to: z.enum(RELEASE_STATUSES), reason: z.string().trim().max(2000).optional() });

export const RELEASE_FLOW: Record<ReleaseStatus, readonly ReleaseStatus[]> = {
  planned: ["in_progress", "cancelled"],
  in_progress: ["deployed", "cancelled", "planned"],
  deployed: [],
  cancelled: [],
};

/** Moves a release. It is deployed only when none of its changes is still open. */
export async function moveRelease(ctx: RequestContext, id: string, raw: z.input<typeof ReleaseMoveSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.change:manage");
  const input = ReleaseMoveSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const r = await tx.release.findUnique({ where: { id }, include: { changes: { select: { status: true } } } });
    if (!r) throw new NotFoundError("Release");
    const from = r.status as ReleaseStatus;
    if (!RELEASE_FLOW[from].includes(input.to)) throw new ConflictError(`A release can't move from ${from} to ${input.to}`);
    if (input.to === "cancelled" && !ReasonSchema.safeParse(input.reason ?? "").success)
      throw new ValidationError("Give a reason of at least 10 characters", { field: "reason" });
    if (input.to === "deployed" && r.changes.some((c) => !["closed", "cancelled", "rejected"].includes(c.status)))
      throw new ConflictError("Close every change in the release first");
    await tx.release.update({ where: { id }, data: { status: input.to, ...(input.to === "deployed" ? { deployedAt: at } : {}) } });
    await logActivity(tx, ctx.tenantId, { recordType: "release", recordId: id, kind: "status", body: input.reason ?? null, data: { from, to: input.to }, authorId: ctx.membershipId, at });
  });
}

/** Adds a change to a release, or takes it out (releaseId null). */
export async function setChangeRelease(ctx: RequestContext, changeId: string, releaseId: string | null): Promise<void> {
  requirePermission(ctx, "itsm.change:manage");
  await withContext(ctx, async (tx) => {
    const c = await tx.changeRequest.findUnique({ where: { id: changeId }, select: { id: true } });
    if (!c) throw new NotFoundError("Change");
    if (releaseId) {
      const r = await tx.release.findUnique({ where: { id: releaseId }, select: { status: true } });
      if (!r) throw new NotFoundError("Release");
      if (r.status === "deployed" || r.status === "cancelled") throw new ConflictError("This release is closed");
    }
    await tx.changeRequest.update({ where: { id: changeId }, data: { releaseId } });
  });
}

export interface ReleaseView {
  id: string;
  ref: string;
  name: string;
  version: string;
  description: string | null;
  plannedDate: string | null;
  deployedAt: string | null;
  status: ReleaseStatus;
  ownerId: string | null;
  ownerName: string | null;
  changes: Array<{ id: string; ref: string; title: string; type: string; status: string }>;
}

export async function listReleases(ctx: RequestContext): Promise<ReleaseView[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.release.findMany({
      include: { changes: { select: { id: true, number: true, title: true, type: true, status: true }, orderBy: { number: "asc" } } },
      orderBy: [{ plannedDate: { sort: "desc", nulls: "first" } }, { number: "desc" }],
      take: 200,
    });
    const { people } = await namesFor(tx, rows.map((r) => r.ownerId), []);
    return rows.map((r) => ({
      id: r.id,
      ref: itsmRef("release", r.number),
      name: r.name,
      version: r.version,
      description: r.description,
      plannedDate: r.plannedDate ? dateOnly(r.plannedDate) : null,
      deployedAt: r.deployedAt?.toISOString() ?? null,
      status: r.status as ReleaseStatus,
      ownerId: r.ownerId,
      ownerName: r.ownerId ? (people.get(r.ownerId) ?? null) : null,
      changes: r.changes.map((c) => ({ id: c.id, ref: itsmRef("change", c.number), title: c.title, type: c.type, status: c.status })),
    }));
  });
}
