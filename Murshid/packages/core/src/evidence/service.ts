import path from "node:path";
import { evidenceCoach, type CriterionBrief, type EvidenceCoach, type EvidenceCoachInput } from "@murshid/ai/prompts";
import { setAuditReason, withTenant, type Prisma, type Tx } from "@murshid/db";
import { sha256Hex } from "@murshid/integrations";
import {
  addDays,
  can,
  canInSomeScope,
  DocumentTypeSchema,
  evidenceRef,
  isoDate,
  isOpenTask,
  localDate,
  newId,
  parseRequiredEvidence,
  parseTenantSettings,
  pickText,
  REASON_MIN_LENGTH,
  type EvidenceKind,
  type EvidenceStatus,
  type LocalizedText,
  type NotificationPayload,
  type ResourceScope,
  type TaskStatus,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { AiFailedError, AiUnavailableError, runStructured } from "../ai";
import { evidenceBackedLevel, writeSnapshots } from "../assessment";
import { fileStore } from "../channels";
import { audit, membershipNames, withContext, type RequestContext } from "../context";
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../errors";
import { parseDocument, MAX_UPLOAD_BYTES } from "../knowledge";
import { logger } from "../logger";
import { notify } from "../notifications";
import { enforceSod } from "../sod";
import { canSubmitTaskEvidence, criteriaFor, nextNumbers, taskAccess, transitionTask } from "../tasks";
import { evidenceMimeType, expiresAt, runChecks, type EvidenceCheck } from "./checks";

/**
 * Evidence (PLAN 3.6, docs/ARCHITECTURE.md §13). Files are stored once under their SHA-256 and
 * never overwritten; a correction is a new version with the same number. A reviewer approves or
 * rejects a submitted record (segregation of duties applies); approval recomputes the
 * evidence-backed maturity of the linked controls, and expiry takes it away again.
 */

const STORED_EXCERPT = 20_000;
const COACH_EXCERPT = 8_000;

const DateSchema = z.iso.date();

export const EvidenceCreateSchema = z
  .object({
    taskId: z.uuid().optional(),
    requiredKey: z.string().trim().min(1).max(40).optional(),
    /** Evidence for a control without a task (control owners). */
    controlId: z.uuid().optional(),
    criterionIds: z.array(z.uuid()).max(20).default([]),
    /** A new version of this record: same number, links copied. */
    previousId: z.uuid().optional(),
    title: z.string().trim().min(2).max(300),
    description: z.string().trim().max(4000).optional(),
    kind: z.enum(["file", "link", "system_record"]).default("file"),
    externalUrl: z.url({ protocol: /^https?$/ }).max(2000).optional(),
    externalRef: z.string().trim().min(1).max(300).optional(),
    /** What the record is (policy, procedure, …); a task's required item gives it otherwise. */
    documentType: DocumentTypeSchema.optional(),
    periodStart: DateSchema.optional(),
    periodEnd: DateSchema.optional(),
    validUntil: DateSchema.optional(),
  })
  .refine((v) => !v.periodStart || !v.periodEnd || v.periodStart <= v.periodEnd, {
    message: "The period starts after it ends",
    path: ["periodEnd"],
  });
export type EvidenceCreateInput = z.input<typeof EvidenceCreateSchema>;

export interface EvidenceUpload {
  bytes: Uint8Array;
  fileName: string;
}

export interface EvidenceCreateOptions {
  /**
   * "setup": the setup wizard has checked `setup:run`, so the Tenant Admin may add evidence for any
   * control without `evidence:submit` (ADR 0031). Only core/setup passes it.
   */
  authorizedBy?: "setup";
  /** Hand the record to review straight away, after the coach has run. */
  submit?: boolean;
}

export interface CoachReport {
  checks: EvidenceCheck[];
  ai: EvidenceCoach | null;
  /** Why there is no AI review: the format can't be read, or the model was unavailable or failed. */
  aiSkipped: "unreadable" | "unavailable" | "failed" | null;
  aiMessage: LocalizedText | null;
  ranAt: string;
}

// ---------------------------------------------------------------------------------------------
// Helpers

type EvidenceRecord = Prisma.EvidenceGetPayload<object>;

/** A safe display name: the last path segment, without control characters, at most 200 characters. */
export function cleanFileName(name: string): string {
  const visible = [...name.replaceAll("\\", "/")].filter((ch) => ch.charCodeAt(0) >= 32 && ch !== "\u007f" && ch !== '"').join("");
  const base = path.basename(visible).trim();
  return (base || "evidence").slice(-200);
}

function storageKey(tenantId: string, sha256: string): string {
  return `tenants/${tenantId}/evidence/${sha256}`;
}

/** Text for the coach and the reviewer; null when the format can't be read as text. */
export async function extractEvidenceText(bytes: Uint8Array, fileName: string, mimeType: string): Promise<string | null> {
  return extractText(bytes, fileName, mimeType);
}

async function extractText(bytes: Uint8Array, fileName: string, mimeType: string): Promise<string | null> {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  try {
    if (["csv", "json", "xml", "log"].includes(ext)) return new TextDecoder().decode(bytes).slice(0, STORED_EXCERPT);
    if (!["pdf", "docx", "html", "txt", "md"].includes(ext)) return null;
    const doc = await parseDocument(bytes, mimeType, fileName);
    return doc.blocks.map((b) => b.text).join("\n").slice(0, STORED_EXCERPT);
  } catch (error) {
    logger().warn({ err: error, fileName }, "evidence text extraction failed");
    return null;
  }
}

async function lockEvidence(tx: Tx, id: string): Promise<EvidenceRecord> {
  await tx.$queryRaw`SELECT id FROM app.evidence WHERE id = ${id}::uuid FOR UPDATE`;
  const evidence = await tx.evidence.findUnique({ where: { id } });
  if (!evidence) throw new NotFoundError("Evidence");
  return evidence;
}

async function linksOf(tx: Tx, evidenceId: string) {
  return (await linksOfMany(tx, [evidenceId])).get(evidenceId)!;
}

/** The tasks and controls each record is linked to, in three queries however many records (lists). */
async function linksOfMany(tx: Tx, evidenceIds: string[]) {
  const [tasks, controls] = await Promise.all([
    tx.evidenceTask.findMany({
      where: { evidenceId: { in: evidenceIds } },
      select: {
        evidenceId: true,
        requiredKey: true,
        task: {
          select: {
            id: true,
            number: true,
            title: true,
            status: true,
            dueDate: true,
            ownerId: true,
            reviewerId: true,
            requiredEvidence: true,
          },
        },
      },
    }),
    tx.evidenceControl.findMany({
      where: { evidenceId: { in: evidenceIds } },
      select: {
        evidenceId: true,
        controlId: true,
        criterionId: true,
        control: { select: { id: true, code: true, title: true, frameworkId: true, domainId: true } },
      },
    }),
  ]);
  const controlIds = [...new Set(controls.map((c) => c.controlId))];
  const statuses = controlIds.length
    ? await tx.controlStatus.findMany({ where: { controlId: { in: controlIds } }, select: { controlId: true, ownerId: true } })
    : [];
  const ownerOf = new Map(statuses.map((s) => [s.controlId, s.ownerId]));
  return new Map(
    evidenceIds.map((id) => {
      const mine = controls.filter((c) => c.evidenceId === id);
      const uniqueControls = [...new Map(mine.map((c) => [c.controlId, c.control])).values()];
      return [
        id,
        {
          tasks: tasks.filter((t) => t.evidenceId === id).map(({ requiredKey, task }) => ({ requiredKey, task })),
          controls: uniqueControls.map((c) => ({ ...c, ownerId: ownerOf.get(c.id) ?? null })),
          criterionIds: [...new Set(mine.map((c) => c.criterionId).filter((cid): cid is string => !!cid))],
        },
      ];
    }),
  );
}
type Links = Awaited<ReturnType<typeof linksOf>>;

function resourcesOf(links: Links): ResourceScope[] {
  return links.controls.map((c) => ({ frameworkId: c.frameworkId, domainId: c.domainId }));
}

function grantedEverywhere(ctx: RequestContext, permission: "evidence:read" | "evidence:submit" | "evidence:approve", links: Links) {
  const resources = resourcesOf(links);
  return resources.length ? resources.every((r) => can(ctx.subject, permission, r)) : can(ctx.subject, permission);
}

function involved(ctx: RequestContext, e: EvidenceRecord, links: Links): boolean {
  const me = ctx.membershipId;
  if (!me) return false;
  return (
    e.createdById === me ||
    e.submittedById === me ||
    links.tasks.some((t) => t.task.ownerId === me || t.task.reviewerId === me) ||
    links.controls.some((c) => c.ownerId === me)
  );
}

function canReadEvidence(ctx: RequestContext, e: EvidenceRecord, links: Links): boolean {
  return involved(ctx, e, links) || grantedEverywhere(ctx, "evidence:read", links) || grantedEverywhere(ctx, "evidence:approve", links);
}

/** Owner or manager of a linked task, the creator, or `evidence:submit` over the linked controls. */
async function canEditEvidence(tx: Tx, ctx: RequestContext, e: EvidenceRecord, links: Links): Promise<boolean> {
  if (!ctx.membershipId || !canInSomeScope(ctx.subject, "evidence:submit")) return false;
  if (e.createdById === ctx.membershipId) return true;
  for (const link of links.tasks) {
    const access = await taskAccess(tx, ctx, link.task.id).catch(() => null);
    if (access && canSubmitTaskEvidence(access.actor, access.facts)) return true;
  }
  return links.controls.length > 0 && grantedEverywhere(ctx, "evidence:submit", links);
}

/** `evidence:approve` over every linked control, or the assigned reviewer of a linked task. */
function canReviewEvidence(ctx: RequestContext, links: Links): boolean {
  const me = ctx.membershipId;
  if (!me) return false;
  if (grantedEverywhere(ctx, "evidence:approve", links)) return true;
  return links.tasks.some((t) => t.task.reviewerId === me) && canInSomeScope(ctx.subject, "evidence:approve");
}

/** The segregation-of-duties conflicts a review by `me` would hit. */
function reviewConflicts(e: EvidenceRecord, links: Links, me: string | null) {
  return {
    submitter: !!me && (e.submittedById === me || e.createdById === me),
    taskOwner: !!me && links.tasks.some((t) => t.task.ownerId === me),
    controlOwner: !!me && links.controls.some((c) => c.ownerId === me),
  };
}

function payloadOf(e: Pick<EvidenceRecord, "id" | "number" | "title">, links: Links, extra: Partial<NotificationPayload> = {}): NotificationPayload {
  const task = links.tasks[0]?.task;
  return {
    link: `/evidence/${e.id}`,
    evidenceNumber: e.number,
    evidenceTitle: e.title,
    ...(task ? { taskNumber: task.number, taskTitle: task.title as LocalizedText } : {}),
    ...extra,
  };
}

async function actorName(tx: Tx, ctx: RequestContext): Promise<string | undefined> {
  if (!ctx.membershipId) return undefined;
  return (await membershipNames(tx, [ctx.membershipId])).get(ctx.membershipId);
}

const toDate = (value: string | undefined | null) => (value ? new Date(`${value}T00:00:00Z`) : null);

// ---------------------------------------------------------------------------------------------
// Maturity

export interface LevelChange {
  controlId: string;
  before: number | null;
  after: number | null;
}

/**
 * Recomputes the evidence-backed level of the given controls from their approved, unexpired
 * evidence, stores it in ControlStatus and writes "evidence" snapshots for what changed. A control
 * with no approved evidence at all keeps null ("no evidence yet"), so it doesn't read as drift.
 */
export async function recomputeEvidenceLevels(
  tx: Tx,
  ctx: { tenantId: string; settings: TenantSettings; membershipId?: string | null },
  controlIds: readonly string[],
  now: Date = new Date(),
): Promise<LevelChange[]> {
  if (!controlIds.length) return [];
  const [criteria, records, controls, statuses] = await Promise.all([
    criteriaFor(tx, controlIds),
    tx.evidenceControl.findMany({
      where: { controlId: { in: [...controlIds] }, criterionId: { not: null }, evidence: { status: "approved" } },
      select: { controlId: true, criterionId: true, evidence: { select: { validUntil: true } } },
    }),
    tx.control.findMany({ where: { id: { in: [...controlIds] } }, select: { id: true, frameworkId: true } }),
    tx.controlStatus.findMany({ where: { controlId: { in: [...controlIds] } } }),
  ]);
  const statusOf = new Map(statuses.map((s) => [s.controlId, s]));
  const changes: LevelChange[] = [];
  const changedByFramework = new Map<string, string[]>();
  for (const control of controls) {
    const mine = records.filter((r) => r.controlId === control.id);
    const level = mine.length
      ? evidenceBackedLevel(
          criteria.get(control.id) ?? [],
          mine.map((r) => ({ criterionId: r.criterionId!, status: "approved" as const, expiresAt: expiresAt(r.evidence.validUntil) })),
          now,
        )
      : null;
    const before = statusOf.get(control.id)?.evidenceBackedLevel ?? null;
    if (before === level) continue;
    changes.push({ controlId: control.id, before, after: level });
    await tx.controlStatus.upsert({
      where: { tenantId_controlId: { tenantId: ctx.tenantId, controlId: control.id } },
      create: {
        id: newId(),
        tenantId: ctx.tenantId,
        controlId: control.id,
        frameworkId: control.frameworkId,
        evidenceBackedLevel: level,
        changedAt: now,
        changedById: ctx.membershipId ?? null,
      },
      update: { evidenceBackedLevel: level, changedAt: now, changedById: ctx.membershipId ?? null },
    });
    changedByFramework.set(control.frameworkId, [...(changedByFramework.get(control.frameworkId) ?? []), control.id]);
  }
  for (const [frameworkId, ids] of changedByFramework) {
    await writeSnapshots(tx, ctx, frameworkId, "evidence", { controlIds: ids });
  }
  return changes;
}

// ---------------------------------------------------------------------------------------------
// Create

/**
 * Stores a new evidence record (a draft) and runs the coach. The file goes to object storage
 * under its SHA-256; storing the same bytes twice is a no-op, so a failed transaction leaves at
 * most an unreferenced copy behind, never a changed one.
 */
export async function createEvidence(
  ctx: RequestContext,
  raw: EvidenceCreateInput,
  file?: EvidenceUpload,
  options: EvidenceCreateOptions = {},
): Promise<string> {
  const input = EvidenceCreateSchema.parse(raw);
  const authorized = options.authorizedBy === "setup";
  if (!ctx.membershipId) throw new ForbiddenError("evidence:submit");
  if (input.kind === "file" && !file) throw new ValidationError("Attach a file", { field: "file" });
  if (input.kind === "link" && !input.externalUrl) throw new ValidationError("Give the link", { field: "externalUrl" });
  if (input.kind === "system_record" && !input.externalRef) throw new ValidationError("Give the record reference", { field: "externalRef" });

  let stored: { fileName: string; mimeType: string; sha256: string; sizeBytes: number; excerpt: string | null; bytes: Uint8Array } | null = null;
  if (input.kind === "file" && file) {
    const fileName = cleanFileName(file.fileName);
    const mimeType = evidenceMimeType(fileName);
    if (!mimeType) throw new ValidationError("This file type is not accepted as evidence", { field: "file" });
    if (file.bytes.byteLength === 0) throw new ValidationError("The file is empty", { field: "file" });
    if (file.bytes.byteLength > MAX_UPLOAD_BYTES) throw new ValidationError("The file is larger than 20 MB", { field: "file" });
    stored = {
      fileName,
      mimeType,
      sha256: sha256Hex(file.bytes),
      sizeBytes: file.bytes.byteLength,
      excerpt: await extractText(file.bytes, fileName, mimeType),
      bytes: file.bytes,
    };
  }

  const id = await withContext(ctx, async (tx) => {
    const target = await resolveTarget(tx, ctx, input, authorized);
    if (stored) await fileStore().putIfAbsent(storageKey(ctx.tenantId, stored.sha256), stored.bytes, stored.mimeType);
    const id = newId();
    await tx.evidence.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number: target.number,
        version: target.version,
        previousId: target.previousId,
        title: input.title,
        description: input.description ?? null,
        kind: input.kind,
        storageKey: stored ? storageKey(ctx.tenantId, stored.sha256) : null,
        sha256: stored?.sha256 ?? null,
        fileName: stored?.fileName ?? null,
        mimeType: stored?.mimeType ?? null,
        sizeBytes: stored?.sizeBytes ?? null,
        textExcerpt: stored?.excerpt ?? null,
        externalUrl: input.kind === "link" ? input.externalUrl! : null,
        externalRef: input.externalRef ?? null,
        documentType: input.documentType ?? target.documentType,
        periodStart: toDate(input.periodStart),
        periodEnd: toDate(input.periodEnd),
        validUntil: toDate(input.validUntil),
        createdById: ctx.membershipId!,
      },
    });
    if (target.tasks.length) {
      await tx.evidenceTask.createMany({
        data: target.tasks.map((t) => ({ id: newId(), tenantId: ctx.tenantId, evidenceId: id, taskId: t.taskId, requiredKey: t.requiredKey })),
      });
    }
    if (target.controls.length) {
      await tx.evidenceControl.createMany({
        data: target.controls.map((c) => ({ id: newId(), tenantId: ctx.tenantId, evidenceId: id, controlId: c.controlId, criterionId: c.criterionId })),
      });
    }
    return id;
  });
  await coach(ctx, id, new Date(), authorized).catch((error) => logger().warn({ err: error, evidenceId: id }, "evidence coach failed"));
  if (options.submit) await submit(ctx, id, authorized);
  return id;
}

interface Target {
  number: number;
  version: number;
  previousId: string | null;
  documentType: string | null;
  tasks: Array<{ taskId: string; requiredKey: string | null }>;
  controls: Array<{ controlId: string; criterionId: string | null }>;
}

async function resolveTarget(
  tx: Tx,
  ctx: RequestContext,
  input: z.output<typeof EvidenceCreateSchema>,
  authorized: boolean,
): Promise<Target> {
  if (input.previousId) {
    const previous = await lockEvidence(tx, input.previousId);
    const links = await linksOf(tx, previous.id);
    if (!canReadEvidence(ctx, previous, links)) throw new NotFoundError("Evidence");
    if (!(await canEditEvidence(tx, ctx, previous, links))) throw new ForbiddenError("evidence:submit");
    const latest = await tx.evidence.findFirst({ where: { number: previous.number }, orderBy: { version: "desc" } });
    if (latest!.id !== previous.id) throw new ConflictError("A newer version exists", { code: "not_latest_version" });
    if (previous.status === "submitted") throw new ConflictError("The current version is under review", { code: "under_review" });
    const controls = await tx.evidenceControl.findMany({ where: { evidenceId: previous.id }, select: { controlId: true, criterionId: true } });
    const tasks = await tx.evidenceTask.findMany({ where: { evidenceId: previous.id }, select: { taskId: true, requiredKey: true } });
    return {
      number: previous.number,
      version: previous.version + 1,
      previousId: previous.id,
      documentType: previous.documentType,
      tasks,
      controls,
    };
  }

  const number = await nextNumbers(tx, ctx.tenantId, "evidence");
  if (input.taskId) {
    const { task, actor, facts } = await taskAccess(tx, ctx, input.taskId);
    if (!canSubmitTaskEvidence(actor, facts)) throw new ForbiddenError("evidence:submit");
    if (!isOpenTask(task.status as TaskStatus)) throw new ConflictError("The task is closed", { code: "task_closed" });
    const required = parseRequiredEvidence(task.requiredEvidence);
    const item = input.requiredKey ? required.find((r) => r.key === input.requiredKey) : undefined;
    if (input.requiredKey && !item) throw new ValidationError("Unknown required evidence item", { field: "requiredKey" });
    let controls: Target["controls"] = [];
    if (task.controlId) {
      const known = new Set((await criteriaFor(tx, [task.controlId])).get(task.controlId)?.map((c) => c.id) ?? []);
      const criterionIds = (item?.criterionIds ?? []).filter((id) => known.has(id));
      controls = criterionIds.length
        ? criterionIds.map((criterionId) => ({ controlId: task.controlId!, criterionId }))
        : [{ controlId: task.controlId, criterionId: null }];
    }
    return {
      number,
      version: 1,
      previousId: null,
      documentType: item?.documentType ?? null,
      tasks: [{ taskId: task.id, requiredKey: item?.key ?? null }],
      controls,
    };
  }
  if (input.controlId) {
    const control = await tx.control.findUnique({ where: { id: input.controlId }, select: { id: true, frameworkId: true, domainId: true } });
    if (!control) throw new NotFoundError("Control");
    if (!authorized && !can(ctx.subject, "evidence:submit", { frameworkId: control.frameworkId, domainId: control.domainId })) {
      throw new ForbiddenError("evidence:submit");
    }
    const known = new Set((await criteriaFor(tx, [control.id])).get(control.id)?.map((c) => c.id) ?? []);
    const unknown = input.criterionIds.filter((id) => !known.has(id));
    if (unknown.length) throw new ValidationError("A criterion does not belong to this control", { field: "criterionIds" });
    const controls = input.criterionIds.length
      ? input.criterionIds.map((criterionId) => ({ controlId: control.id, criterionId }))
      : [{ controlId: control.id, criterionId: null }];
    return { number, version: 1, previousId: null, documentType: null, tasks: [], controls };
  }
  throw new ValidationError("Link the evidence to a task or a control", { field: "taskId" });
}

export const EvidenceDraftSchema = z
  .object({
    title: z.string().trim().min(2).max(300),
    description: z.string().trim().max(4000).nullable().default(null),
    periodStart: DateSchema.nullable().default(null),
    periodEnd: DateSchema.nullable().default(null),
    validUntil: DateSchema.nullable().default(null),
  })
  .refine((v) => !v.periodStart || !v.periodEnd || v.periodStart <= v.periodEnd, {
    message: "The period starts after it ends",
    path: ["periodEnd"],
  });

/** Corrects a draft's details (the file itself never changes). */
export async function updateEvidenceDraft(ctx: RequestContext, id: string, raw: z.input<typeof EvidenceDraftSchema>): Promise<void> {
  const input = EvidenceDraftSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const e = await lockEvidence(tx, id);
    const links = await linksOf(tx, id);
    if (!canReadEvidence(ctx, e, links)) throw new NotFoundError("Evidence");
    if (!(await canEditEvidence(tx, ctx, e, links))) throw new ForbiddenError("evidence:submit");
    if (e.status !== "draft") throw new ConflictError("Only a draft can be edited", { code: "not_draft" });
    await tx.evidence.update({
      where: { id },
      data: {
        title: input.title,
        description: input.description,
        periodStart: toDate(input.periodStart),
        periodEnd: toDate(input.periodEnd),
        validUntil: toDate(input.validUntil),
      },
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Coach

/**
 * Runs the evidence coach: deterministic checks on the file and its dates, then (when the text
 * can be read) the AI coach against the required item and maturity criteria. Advice only; the
 * report is kept on the record for the submitter and the reviewer.
 */
export async function runCoach(ctx: RequestContext, id: string, now: Date = new Date()): Promise<CoachReport> {
  return coach(ctx, id, now, false);
}

/** `authorized`: the setup wizard's creator of the record (see EvidenceCreateOptions). */
async function coach(ctx: RequestContext, id: string, now: Date, authorized: boolean): Promise<CoachReport> {
  const prepared = await withContext(ctx, async (tx) => {
    const e = await tx.evidence.findUnique({ where: { id } });
    if (!e) throw new NotFoundError("Evidence");
    const links = await linksOf(tx, id);
    if (!canReadEvidence(ctx, e, links)) throw new NotFoundError("Evidence");
    const createdHere = authorized && e.createdById === ctx.membershipId;
    const mayRun = createdHere || (await canEditEvidence(tx, ctx, e, links)) || canReviewEvidence(ctx, links);
    if (!mayRun) throw new ForbiddenError("evidence:submit");
    if (e.status !== "draft" && e.status !== "submitted") throw new ConflictError("The evidence is already decided", { code: "decided" });

    const today = localDate(now, ctx.settings.timeZone);
    const duplicates = e.sha256
      ? await tx.evidence.findMany({ where: { sha256: e.sha256, number: { not: e.number } }, select: { number: true }, distinct: ["number"] })
      : [];
    const taskLink = links.tasks.find((t) => t.requiredKey) ?? links.tasks[0];
    const requirement = taskLink?.requiredKey
      ? (parseRequiredEvidence(taskLink.task.requiredEvidence).find((r) => r.key === taskLink.requiredKey)?.title ?? null)
      : null;
    const criteria = links.criterionIds.length
      ? await tx.maturityCriterion.findMany({
          where: { id: { in: links.criterionIds } },
          select: { code: true, text: true, level: { select: { level: true } } },
          orderBy: [{ sortOrder: "asc" }],
        })
      : [];
    const first = links.controls[0];
    const control = first
      ? await tx.control.findUnique({
          where: { id: first.id },
          select: {
            code: true,
            title: true,
            domain: { select: { code: true, title: true } },
            framework: { select: { code: true, name: true } },
          },
        })
      : null;
    const checks = runChecks({
      kind: e.kind as EvidenceKind,
      fileName: e.fileName,
      sizeBytes: e.sizeBytes,
      excerpt: e.kind === "file" ? e.textExcerpt : null,
      externalUrl: e.externalUrl,
      periodStart: e.periodStart ? isoDate(e.periodStart) : null,
      periodEnd: e.periodEnd ? isoDate(e.periodEnd) : null,
      validUntil: e.validUntil ? isoDate(e.validUntil) : null,
      duplicates: duplicates.map((d) => d.number),
      hasRequirement: !!taskLink?.requiredKey || links.criterionIds.length > 0,
      today,
      warningDays: ctx.settings.tasks.evidenceExpiryWarningDays,
    });
    const input: EvidenceCoachInput = {
      control: control
        ? {
            frameworkCode: control.framework.code,
            frameworkName: pickText(control.framework.name, "en"),
            code: control.code,
            title: pickText(control.title, "en"),
            domain: `${control.domain.code} ${pickText(control.domain.title, "en")}`.trim(),
          }
        : null,
      requirement,
      criteria: criteria.map((c): CriterionBrief => {
        const text = c.text as LocalizedText;
        return { code: c.code, level: c.level.level, text: text.en || text.ar, ...(text.ar ? { textAr: text.ar } : {}) };
      }),
      evidence: {
        title: e.title,
        kind: e.kind,
        fileName: e.fileName,
        periodStart: e.periodStart ? isoDate(e.periodStart) : null,
        periodEnd: e.periodEnd ? isoDate(e.periodEnd) : null,
        validUntil: e.validUntil ? isoDate(e.validUntil) : null,
        excerpt: (e.textExcerpt ?? "").slice(0, COACH_EXCERPT),
      },
      today,
    };
    return { checks, input, readable: !!e.textExcerpt?.trim() };
  });

  let ai: EvidenceCoach | null = null;
  let aiInteractionId: string | null = null;
  let aiSkipped: CoachReport["aiSkipped"] = null;
  let aiMessage: LocalizedText | null = null;
  if (!prepared.readable) {
    aiSkipped = "unreadable";
  } else {
    const codes = new Set(prepared.input.criteria.map((c) => c.code));
    try {
      const run = await runStructured(ctx, evidenceCoach, prepared.input, (o) =>
        o.criteria.filter((c) => !codes.has(c.code)).map((c) => `Unknown criterion code: ${c.code}`),
      );
      ai = run.data;
      aiInteractionId = run.interactionId;
    } catch (error) {
      if (error instanceof AiUnavailableError) aiSkipped = "unavailable";
      else if (error instanceof AiFailedError) aiSkipped = "failed";
      else throw error;
      aiMessage = (error as AppError).localized ?? null;
    }
  }
  const report: CoachReport = { checks: prepared.checks, ai, aiSkipped, aiMessage, ranAt: now.toISOString() };
  await withContext(ctx, async (tx) => {
    const e = await lockEvidence(tx, id);
    if (e.status !== "draft" && e.status !== "submitted") return;
    await tx.evidence.update({
      where: { id },
      data: { coachReport: report as unknown as Prisma.InputJsonValue, aiInteractionId },
    });
  });
  return report;
}

// ---------------------------------------------------------------------------------------------
// Submit and review

/** Hands a draft to review and tells the linked tasks' reviewers. */
export async function submitEvidence(ctx: RequestContext, id: string): Promise<void> {
  await submit(ctx, id, false);
}

async function submit(ctx: RequestContext, id: string, authorized: boolean): Promise<void> {
  await withContext(ctx, async (tx) => {
    const e = await lockEvidence(tx, id);
    const links = await linksOf(tx, id);
    if (!canReadEvidence(ctx, e, links)) throw new NotFoundError("Evidence");
    const createdHere = authorized && e.createdById === ctx.membershipId;
    if (!createdHere && !(await canEditEvidence(tx, ctx, e, links))) throw new ForbiddenError("evidence:submit");
    if (e.status !== "draft") throw new ConflictError("Only a draft can be submitted", { code: "not_draft" });
    if (!e.storageKey && !e.externalUrl && !e.externalRef) throw new ConflictError("The evidence has no content", { code: "no_content" });
    const now = new Date();
    await tx.evidence.update({ where: { id }, data: { status: "submitted", submittedById: ctx.membershipId, submittedAt: now } });
    await notify(tx, ctx.tenantId, {
      type: "evidence.submitted",
      recipientIds: links.tasks.map((t) => t.task.reviewerId),
      actorId: ctx.membershipId,
      dedupeKey: `submitted:${id}`,
      payload: payloadOf(e, links, { actorName: await actorName(tx, ctx) }),
    });
  });
}

export const ReviewSchema = z.object({
  verdict: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(2000).optional(),
  /** Overrides the control-owner rule (needs `sod:override`). */
  sodOverrideReason: z.string().trim().max(2000).optional(),
});
export type ReviewInput = z.input<typeof ReviewSchema>;

export interface ReviewResult {
  status: "approved" | "rejected";
  levelChanges: LevelChange[];
  /** Linked tasks the decision moved (closed after approval, sent back after rejection). */
  taskMoves: Array<{ taskId: string; to: TaskStatus }>;
}

/**
 * Approves or rejects submitted evidence. Segregation of duties: the submitter, a linked task's
 * owner and (unless overridden with a reason) a linked control's owner cannot review it. Approval
 * recomputes the evidence-backed level of the linked controls in the same transaction.
 */
export async function reviewEvidence(ctx: RequestContext, id: string, raw: ReviewInput): Promise<ReviewResult> {
  const input = ReviewSchema.parse(raw);
  const reason = input.reason?.trim() ?? "";
  if (input.verdict === "reject" && reason.length < REASON_MIN_LENGTH) {
    throw new ValidationError(`Give a reason of at least ${REASON_MIN_LENGTH} characters`, { field: "reason" });
  }
  const outcome = await withContext(ctx, async (tx) => {
    const e = await lockEvidence(tx, id);
    const links = await linksOf(tx, id);
    if (!canReadEvidence(ctx, e, links)) throw new NotFoundError("Evidence");
    if (!canReviewEvidence(ctx, links)) throw new ForbiddenError("evidence:approve");
    if (e.status !== "submitted") throw new ConflictError("Only submitted evidence can be reviewed", { code: "not_submitted" });

    const entity = { entityType: "evidence", entityId: id };
    await enforceSod(tx, ctx, {
      rule: "evidence_submitter_approver",
      conflictingIds: [e.submittedById, e.createdById].filter((x): x is string => !!x),
      ...entity,
    });
    await enforceSod(tx, ctx, {
      rule: "task_owner_reviewer",
      conflictingIds: links.tasks.map((t) => t.task.ownerId).filter((x): x is string => !!x),
      ...entity,
    });
    const sod = await enforceSod(tx, ctx, {
      rule: "control_owner_evidence_review",
      conflictingIds: links.controls.map((c) => c.ownerId).filter((x): x is string => !!x),
      overrideReason: input.sodOverrideReason,
      ...entity,
    });

    const now = new Date();
    const status = input.verdict === "approve" ? ("approved" as const) : ("rejected" as const);
    if (reason) await setAuditReason(tx, reason);
    await tx.evidenceReview.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        evidenceId: id,
        reviewerId: ctx.membershipId!,
        verdict: input.verdict,
        reason,
        sodOverrideReason: sod.overridden ? input.sodOverrideReason! : null,
      },
    });
    await tx.evidence.update({ where: { id }, data: { status, decidedAt: now } });
    const levelChanges =
      status === "approved" ? await recomputeEvidenceLevels(tx, ctx, links.controls.map((c) => c.id), now) : [];
    await notify(tx, ctx.tenantId, {
      type: status === "approved" ? "evidence.approved" : "evidence.rejected",
      recipientIds: [e.createdById, e.submittedById, ...links.tasks.map((t) => t.task.ownerId)],
      actorId: ctx.membershipId,
      payload: payloadOf(e, links, { actorName: await actorName(tx, ctx), ...(reason ? { reason } : {}) }),
    });
    return { status, levelChanges, e, links };
  });

  // Follow-up on the linked tasks, each in its own transaction with the task's own guards: the
  // task's reviewer closes a task whose evidence is now complete, or sends it back.
  const taskMoves: ReviewResult["taskMoves"] = [];
  for (const { task } of outcome.links.tasks) {
    if (task.status !== "in_review" || task.reviewerId !== ctx.membershipId) continue;
    const to: TaskStatus = outcome.status === "approved" ? "done" : "in_progress";
    try {
      await transitionTask(ctx, task.id, {
        to,
        ...(to === "in_progress" ? { reason: `${evidenceRef(outcome.e.number)}: ${reason}` } : {}),
      });
      taskMoves.push({ taskId: task.id, to });
    } catch (error) {
      // Other evidence still missing, or a guard says no: the task stays where it is.
      if (!(error instanceof AppError)) throw error;
    }
  }
  return { status: outcome.status, levelChanges: outcome.levelChanges, taskMoves };
}

// ---------------------------------------------------------------------------------------------
// Expiry (worker, daily)

export interface ExpiryResult {
  expired: number;
  warned: number;
  levelChanges: number;
}

/**
 * Expires approved evidence whose valid-until date has passed (in the tenant's calendar), lowers
 * the evidence-backed level it supported, and warns submitters ahead of expiry.
 */
export async function expireEvidence(tenantId: string, now: Date = new Date()): Promise<ExpiryResult> {
  return withTenant(
    { tenantId, actorType: "system" },
    async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
      const settings = parseTenantSettings(tenant?.settings);
      const today = localDate(now, settings.timeZone);
      const todayDate = new Date(`${today}T00:00:00Z`);

      const lapsed = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.evidence WHERE status = 'approved' AND valid_until < ${todayDate}::date
         ORDER BY valid_until FOR UPDATE SKIP LOCKED`;
      const controlIds = new Set<string>();
      for (const { id } of lapsed) {
        const e = await tx.evidence.update({ where: { id }, data: { status: "expired", expiredAt: now } });
        const links = await linksOf(tx, id);
        links.controls.forEach((c) => controlIds.add(c.id));
        await notify(tx, tenantId, {
          type: "evidence.expired",
          recipientIds: [e.submittedById, e.createdById, ...links.tasks.map((t) => t.task.ownerId), ...links.controls.map((c) => c.ownerId)],
          dedupeKey: `expired:${id}`,
          payload: payloadOf(e, links, { validUntil: e.validUntil ? isoDate(e.validUntil) : undefined }),
        });
      }
      const changes = await recomputeEvidenceLevels(tx, { tenantId, settings }, [...controlIds], now);

      const horizon = new Date(`${addDays(today, settings.tasks.evidenceExpiryWarningDays)}T00:00:00Z`);
      const soon = await tx.evidence.findMany({
        where: { status: "approved", validUntil: { gte: todayDate, lte: horizon } },
        select: { id: true, number: true, version: true, title: true, validUntil: true, submittedById: true, createdById: true },
      });
      let warned = 0;
      for (const e of soon) {
        // Already renewed: a newer version is waiting or approved.
        const newer = await tx.evidence.count({ where: { number: e.number, version: { gt: e.version }, status: { in: ["submitted", "approved"] } } });
        if (newer) continue;
        const links = await linksOf(tx, e.id);
        const validUntil = isoDate(e.validUntil!);
        warned += await notify(tx, tenantId, {
          type: "evidence.expiring",
          recipientIds: [e.submittedById, e.createdById, ...links.tasks.map((t) => t.task.ownerId)],
          dedupeKey: `expiring:${e.id}:${validUntil}`,
          payload: payloadOf(e, links, { validUntil }),
        });
      }
      return { expired: lapsed.length, warned, levelChanges: changes.length };
    },
    { reason: "Evidence expiry" },
  );
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface EvidenceRow {
  id: string;
  number: number;
  version: number;
  ref: string;
  title: string;
  kind: EvidenceKind;
  status: EvidenceStatus;
  fileName: string | null;
  sizeBytes: number | null;
  validUntil: string | null;
  createdAt: Date;
  submittedAt: Date | null;
  submittedBy: string | null;
  coachVerdict: EvidenceCoach["verdict"] | null;
  controls: Array<{ id: string; code: string }>;
  tasks: Array<{ id: string; number: number; title: LocalizedText }>;
  /** Superseded by a newer version. */
  superseded: boolean;
}

export const EvidenceFilterSchema = z.object({
  /** review: waiting for my decision; mine: created or submitted by me; expiring: approved, expiring soon. */
  queue: z.enum(["all", "review", "mine", "expiring"]).default("all"),
  status: z.enum(["draft", "submitted", "approved", "rejected", "expired"]).optional(),
  taskId: z.uuid().optional(),
  controlId: z.uuid().optional(),
  q: z.string().trim().max(200).optional(),
  includeSuperseded: z.boolean().default(false),
  limit: z.number().int().min(1).max(500).default(200),
});
export type EvidenceFilter = z.input<typeof EvidenceFilterSchema>;

export async function listEvidence(ctx: RequestContext, raw: EvidenceFilter = {}): Promise<EvidenceRow[]> {
  const f = EvidenceFilterSchema.parse(raw);
  if (!canInSomeScope(ctx.subject, "evidence:read") && !canInSomeScope(ctx.subject, "evidence:approve") && !ctx.membershipId) {
    throw new ForbiddenError("evidence:read");
  }
  return withContext(ctx, async (tx) => {
    const today = localDate(new Date(), ctx.settings.timeZone);
    const where: Prisma.EvidenceWhereInput = {
      ...(f.status ? { status: f.status } : {}),
      ...(f.queue === "review" ? { status: "submitted" } : {}),
      ...(f.queue === "mine" ? { OR: [{ createdById: ctx.membershipId ?? undefined }, { submittedById: ctx.membershipId ?? undefined }] } : {}),
      ...(f.queue === "expiring"
        ? {
            status: "approved",
            validUntil: {
              gte: new Date(`${today}T00:00:00Z`),
              lte: new Date(`${addDays(today, ctx.settings.tasks.evidenceExpiryWarningDays)}T00:00:00Z`),
            },
          }
        : {}),
      ...(f.taskId ? { tasks: { some: { taskId: f.taskId } } } : {}),
      ...(f.controlId ? { controls: { some: { controlId: f.controlId } } } : {}),
      ...(f.q
        ? {
            OR: [
              { title: { contains: f.q, mode: "insensitive" } },
              { fileName: { contains: f.q, mode: "insensitive" } },
              ...(/^\d+$/.test(f.q.replace(/^e-?/i, "")) ? [{ number: Number(f.q.replace(/^e-?/i, "")) }] : []),
            ],
          }
        : {}),
    };
    const rows = await tx.evidence.findMany({ where, orderBy: [{ number: "desc" }, { version: "desc" }], take: f.limit * 2 });
    const latest = await tx.evidence.groupBy({ by: ["number"], where: { number: { in: rows.map((r) => r.number) } }, _max: { version: true } });
    const latestOf = new Map(latest.map((l) => [l.number, l._max.version ?? 1]));
    const names = await membershipNames(tx, rows.map((r) => r.submittedById));
    const linksById = await linksOfMany(tx, rows.map((r) => r.id));
    const out: EvidenceRow[] = [];
    for (const e of rows) {
      const superseded = (latestOf.get(e.number) ?? e.version) > e.version;
      if (superseded && !f.includeSuperseded) continue;
      const links = linksById.get(e.id)!;
      if (!canReadEvidence(ctx, e, links)) continue;
      if (f.queue === "review") {
        const c = reviewConflicts(e, links, ctx.membershipId);
        if (!canReviewEvidence(ctx, links) || c.submitter || c.taskOwner) continue;
      }
      const report = e.coachReport as unknown as CoachReport | null;
      out.push({
        id: e.id,
        number: e.number,
        version: e.version,
        ref: evidenceRef(e.number),
        title: e.title,
        kind: e.kind as EvidenceKind,
        status: e.status as EvidenceStatus,
        fileName: e.fileName,
        sizeBytes: e.sizeBytes,
        validUntil: e.validUntil ? isoDate(e.validUntil) : null,
        createdAt: e.createdAt,
        submittedAt: e.submittedAt,
        submittedBy: e.submittedById ? (names.get(e.submittedById) ?? null) : null,
        coachVerdict: report?.ai?.verdict ?? null,
        controls: links.controls.map((c) => ({ id: c.id, code: c.code })),
        tasks: links.tasks.map((t) => ({ id: t.task.id, number: t.task.number, title: t.task.title as LocalizedText })),
        superseded,
      });
      if (out.length >= f.limit) break;
    }
    return out;
  });
}

export interface EvidenceDetail extends EvidenceRow {
  description: string | null;
  mimeType: string | null;
  sha256: string | null;
  externalUrl: string | null;
  externalRef: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  decidedAt: Date | null;
  createdBy: string | null;
  coach: CoachReport | null;
  links: Array<{ taskId: string; taskNumber: number; taskTitle: LocalizedText; requiredKey: string | null; requirement: LocalizedText | null }>;
  criteria: Array<{ id: string; code: string; level: number; text: LocalizedText }>;
  reviews: Array<{ id: string; reviewer: string | null; verdict: "approve" | "reject"; reason: string; sodOverrideReason: string | null; createdAt: Date }>;
  versions: Array<{ id: string; version: number; status: EvidenceStatus; createdAt: Date }>;
  /** Why the actor cannot review it, when they otherwise could. */
  reviewBlock: "submitter" | "task_owner" | null;
  /** The actor owns a linked control: approving needs an override with a reason. */
  needsSodOverride: boolean;
  can: { edit: boolean; submit: boolean; review: boolean; newVersion: boolean; coach: boolean; download: boolean };
}

export async function getEvidence(ctx: RequestContext, id: string): Promise<EvidenceDetail> {
  return withContext(ctx, async (tx) => {
    const e = await tx.evidence.findUnique({ where: { id } });
    if (!e) throw new NotFoundError("Evidence");
    const links = await linksOf(tx, id);
    if (!canReadEvidence(ctx, e, links)) throw new NotFoundError("Evidence");
    const [reviews, versions, criteria, editable] = await Promise.all([
      tx.evidenceReview.findMany({ where: { evidenceId: id }, orderBy: { createdAt: "asc" } }),
      tx.evidence.findMany({ where: { number: e.number }, orderBy: { version: "asc" }, select: { id: true, version: true, status: true, createdAt: true } }),
      links.criterionIds.length
        ? tx.maturityCriterion.findMany({
            where: { id: { in: links.criterionIds } },
            select: { id: true, code: true, text: true, sortOrder: true, level: { select: { level: true } } },
            orderBy: { sortOrder: "asc" },
          })
        : [],
      canEditEvidence(tx, ctx, e, links),
    ]);
    const names = await membershipNames(tx, [e.createdById, e.submittedById, ...reviews.map((r) => r.reviewerId)]);
    const latest = versions[versions.length - 1]!;
    const conflicts = reviewConflicts(e, links, ctx.membershipId);
    const reviewer = canReviewEvidence(ctx, links);
    const report = e.coachReport as unknown as CoachReport | null;
    return {
      id: e.id,
      number: e.number,
      version: e.version,
      ref: evidenceRef(e.number),
      title: e.title,
      kind: e.kind as EvidenceKind,
      status: e.status as EvidenceStatus,
      fileName: e.fileName,
      sizeBytes: e.sizeBytes,
      validUntil: e.validUntil ? isoDate(e.validUntil) : null,
      createdAt: e.createdAt,
      submittedAt: e.submittedAt,
      submittedBy: e.submittedById ? (names.get(e.submittedById) ?? null) : null,
      coachVerdict: report?.ai?.verdict ?? null,
      controls: links.controls.map((c) => ({ id: c.id, code: c.code })),
      tasks: links.tasks.map((t) => ({ id: t.task.id, number: t.task.number, title: t.task.title as LocalizedText })),
      superseded: latest.id !== e.id,
      description: e.description,
      mimeType: e.mimeType,
      sha256: e.sha256,
      externalUrl: e.externalUrl,
      externalRef: e.externalRef,
      periodStart: e.periodStart ? isoDate(e.periodStart) : null,
      periodEnd: e.periodEnd ? isoDate(e.periodEnd) : null,
      decidedAt: e.decidedAt,
      createdBy: names.get(e.createdById) ?? null,
      coach: report,
      links: links.tasks.map((t) => ({
        taskId: t.task.id,
        taskNumber: t.task.number,
        taskTitle: t.task.title as LocalizedText,
        requiredKey: t.requiredKey,
        requirement: t.requiredKey
          ? (parseRequiredEvidence(t.task.requiredEvidence).find((r) => r.key === t.requiredKey)?.title ?? null)
          : null,
      })),
      criteria: criteria.map((c) => ({ id: c.id, code: c.code, level: c.level.level, text: c.text as LocalizedText })),
      reviews: reviews.map((r) => ({
        id: r.id,
        reviewer: names.get(r.reviewerId) ?? null,
        verdict: r.verdict,
        reason: r.reason,
        sodOverrideReason: r.sodOverrideReason,
        createdAt: r.createdAt,
      })),
      versions: versions.map((v) => ({ ...v, status: v.status as EvidenceStatus })),
      reviewBlock: e.status === "submitted" && reviewer ? (conflicts.submitter ? "submitter" : conflicts.taskOwner ? "task_owner" : null) : null,
      needsSodOverride: e.status === "submitted" && reviewer && conflicts.controlOwner,
      can: {
        edit: editable && e.status === "draft",
        submit: editable && e.status === "draft",
        review: reviewer && e.status === "submitted" && !conflicts.submitter && !conflicts.taskOwner,
        newVersion: editable && latest.id === e.id && e.status !== "submitted",
        coach: (editable || reviewer) && (e.status === "draft" || e.status === "submitted"),
        download: !!e.storageKey,
      },
    };
  });
}

export class EvidenceIntegrityError extends AppError {
  constructor(id: string) {
    super("evidence_integrity", 500, `Stored file of evidence ${id} does not match its SHA-256`, {
      localized: {
        ar: "الملف المخزّن لا يطابق بصمته المسجلة. أُبلغ مسؤول النظام.",
        en: "The stored file does not match its recorded fingerprint. An administrator has been notified.",
      },
    });
  }
}

/** The stored file, checked against its SHA-256 before it is handed out. Downloads are audited. */
export async function evidenceFile(ctx: RequestContext, id: string): Promise<{ bytes: Buffer; fileName: string; mimeType: string; sha256: string }> {
  const e = await withContext(ctx, async (tx) => {
    const e = await tx.evidence.findUnique({ where: { id } });
    if (!e) throw new NotFoundError("Evidence");
    if (!canReadEvidence(ctx, e, await linksOf(tx, id))) throw new NotFoundError("Evidence");
    if (!e.storageKey || !e.sha256) throw new NotFoundError("Evidence file");
    await audit(tx, ctx, { action: "evidence.download", entityType: "evidence", entityId: id, metadata: { sha256: e.sha256 } });
    return e;
  });
  const bytes = await fileStore().get(e.storageKey!);
  if (sha256Hex(bytes) !== e.sha256) {
    logger().error({ evidenceId: id, storageKey: e.storageKey }, "evidence file integrity check failed");
    throw new EvidenceIntegrityError(id);
  }
  return { bytes, fileName: e.fileName ?? `${evidenceRef(e.number)}`, mimeType: e.mimeType ?? "application/octet-stream", sha256: e.sha256! };
}
