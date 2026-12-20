import { Prisma, type Tx } from "@murshid/db";
import {
  CI_CLASSES,
  CI_ENVIRONMENTS,
  CI_RELATION_TYPES,
  CI_STATUSES,
  CRITICALITIES,
  itsmRef,
  newId,
  OPEN_INCIDENT_STATUSES,
  type CiClass,
  type CiRelationType,
  type LocalizedText,
  type RecordFacts,
} from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { tagByRules, tagsOf, type ControlTagView } from "./bridge";
import { activityOf, logActivity, namesFor, requireGroup, requireMember, tenantSettings, type ActivityView } from "./common";
import { parseCsv, reconcile, type CmdbRecord, type Drift, type ReconcileReport } from "./reconcile";

/**
 * The CMDB (PLAN 4.7): configuration items, their relationships, a dependency map, and
 * reconciliation with discovery exports. Discovery tools see infrastructure, so business services
 * and applications are not reported missing when absent from an export.
 */

type CiRow = Prisma.ConfigurationItemGetPayload<object>;

export function ciFacts(c: Pick<CiRow, "ciClass" | "criticality" | "environment" | "status" | "ownerId" | "securityRelevant">): RecordFacts {
  return { ciClass: c.ciClass, criticality: c.criticality, environment: c.environment, status: c.status, hasOwner: !!c.ownerId, securityRelevant: c.securityRelevant };
}

const AttributesSchema = z
  .record(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z.union([z.string().max(500), z.number(), z.boolean()]))
  .refine((a) => Object.keys(a).length <= 40, "At most 40 attributes")
  .default({});

const CiInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  ciClass: z.enum(CI_CLASSES),
  environment: z.enum(CI_ENVIRONMENTS).default("production"),
  criticality: z.enum(CRITICALITIES).default("medium"),
  status: z.enum(CI_STATUSES).default("active"),
  ownerId: z.uuid().nullable().default(null),
  supportGroupId: z.uuid().nullable().default(null),
  securityRelevant: z.boolean().default(false),
  attributes: AttributesSchema,
  description: z.string().trim().max(4000).nullable().default(null),
});
export type CiInput = z.input<typeof CiInputSchema>;

/** Creates (id null) or updates a configuration item. */
export async function saveCi(ctx: RequestContext, id: string | null, raw: CiInput): Promise<{ id: string }> {
  requirePermission(ctx, "itsm.cmdb:manage");
  const input = CiInputSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    await Promise.all([requireMember(tx, input.ownerId, "ownerId"), requireGroup(tx, input.supportGroupId, "supportGroupId")]);
    const clash = await tx.configurationItem.findFirst({
      where: { name: { equals: input.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) },
      select: { id: true },
    });
    if (clash) throw new ConflictError("Another configuration item has this name");
    let row: CiRow;
    if (id) {
      const before = await tx.configurationItem.findUnique({ where: { id } });
      if (!before) throw new NotFoundError("Configuration item");
      row = await tx.configurationItem.update({ where: { id }, data: input });
      const changed = (Object.keys(input) as Array<keyof typeof input>).filter((k) => JSON.stringify(input[k]) !== JSON.stringify(before[k]));
      if (changed.length) await logActivity(tx, ctx.tenantId, { recordType: "ci", recordId: id, kind: "update", data: { fields: changed }, authorId: ctx.membershipId });
    } else {
      row = await tx.configurationItem.create({ data: { id: newId(), tenantId: ctx.tenantId, ...input, sourceSystem: "manual" } });
      await logActivity(tx, ctx.tenantId, { recordType: "ci", recordId: row.id, kind: "status", data: { to: row.status }, authorId: ctx.membershipId });
    }
    await tagByRules(tx, ctx.tenantId, "ci", row.id, ciFacts(row));
    return { id: row.id };
  });
}

// ─── Relationships ───────────────────────────────────────────────────────────

/** Relationship types that form a hierarchy and so must not loop. */
const ACYCLIC: readonly CiRelationType[] = ["depends_on", "runs_on", "part_of"];

const RelationshipSchema = z.object({ fromId: z.uuid(), toId: z.uuid(), type: z.enum(CI_RELATION_TYPES) });

/** "from depends on / runs on / connects to / is part of to". */
export async function addRelationship(ctx: RequestContext, raw: z.input<typeof RelationshipSchema>): Promise<{ id: string }> {
  requirePermission(ctx, "itsm.cmdb:manage");
  const input = RelationshipSchema.parse(raw);
  if (input.fromId === input.toId) throw new ValidationError("A configuration item can't relate to itself", { field: "toId" });
  return withContext(ctx, async (tx) => {
    if ((await tx.configurationItem.count({ where: { id: { in: [input.fromId, input.toId] } } })) !== 2) throw new NotFoundError("Configuration item");
    if (ACYCLIC.includes(input.type)) {
      // Adding from → to closes a loop if `from` is already reachable from `to`.
      const loop = await tx.$queryRaw<Array<{ found: boolean }>>`
        WITH RECURSIVE walk(id, depth) AS (
          SELECT ${input.toId}::uuid, 0
          UNION
          SELECT r.to_id, w.depth + 1 FROM app.ci_relationship r JOIN walk w ON r.from_id = w.id
           WHERE r.type = ANY(${[...ACYCLIC]}::app."CiRelationType"[]) AND w.depth < 50
        )
        SELECT EXISTS (SELECT 1 FROM walk WHERE id = ${input.fromId}::uuid) AS found`;
      if (loop[0]?.found) throw new ConflictError("This relationship would create a loop");
    }
    const existing = await tx.ciRelationship.findUnique({ where: { fromId_toId_type: input } });
    if (existing) return { id: existing.id };
    const row = await tx.ciRelationship.create({ data: { id: newId(), tenantId: ctx.tenantId, ...input } });
    await logActivity(tx, ctx.tenantId, { recordType: "ci", recordId: input.fromId, kind: "update", data: { relationship: "added", type: input.type, toId: input.toId }, authorId: ctx.membershipId });
    return { id: row.id };
  });
}

export async function removeRelationship(ctx: RequestContext, id: string): Promise<void> {
  requirePermission(ctx, "itsm.cmdb:manage");
  await withContext(ctx, async (tx) => {
    const row = await tx.ciRelationship.findUnique({ where: { id } });
    if (!row) throw new NotFoundError("Relationship");
    await tx.ciRelationship.delete({ where: { id } });
    await logActivity(tx, ctx.tenantId, { recordType: "ci", recordId: row.fromId, kind: "update", data: { relationship: "removed", type: row.type, toId: row.toId }, authorId: ctx.membershipId });
  });
}

export interface MapNode {
  id: string;
  name: string;
  ciClass: CiClass;
  criticality: string;
  status: string;
  /** Hops from the centre: negative upstream (what it needs), positive downstream (what needs it). */
  level: number;
}
export interface MapEdge {
  fromId: string;
  toId: string;
  type: CiRelationType;
}

/**
 * The dependency map around a CI, `depth` hops each way. Upstream: what the CI depends on (its
 * outgoing edges); downstream: what depends on it (incoming edges), i.e. what an outage affects.
 */
export async function dependencyMap(ctx: RequestContext, id: string, depth = 3): Promise<{ nodes: MapNode[]; edges: MapEdge[] }> {
  requirePermission(ctx, "itsm.cmdb:read");
  const hops = Math.min(Math.max(depth, 1), 6);
  return withContext(ctx, async (tx) => {
    const centre = await tx.configurationItem.findUnique({ where: { id }, select: { id: true } });
    if (!centre) throw new NotFoundError("Configuration item");
    const reached = await tx.$queryRaw<Array<{ id: string; level: number }>>`
      WITH RECURSIVE up(id, level) AS (
        SELECT ${id}::uuid, 0
        UNION
        SELECT r.to_id, u.level - 1 FROM app.ci_relationship r JOIN up u ON r.from_id = u.id WHERE u.level > ${-hops}
      ), down(id, level) AS (
        SELECT ${id}::uuid, 0
        UNION
        SELECT r.from_id, d.level + 1 FROM app.ci_relationship r JOIN down d ON r.to_id = d.id WHERE d.level < ${hops}
      )
      SELECT id, level FROM (
        SELECT id, max(level) AS level FROM up GROUP BY id
        UNION ALL
        SELECT id, min(level) AS level FROM down WHERE level > 0 GROUP BY id
      ) x`;
    const level = new Map<string, number>();
    for (const r of reached) {
      const prev = level.get(r.id);
      // A CI reached both ways keeps the level nearer the centre.
      if (prev === undefined || Math.abs(Number(r.level)) < Math.abs(prev)) level.set(r.id, Number(r.level));
    }
    const ids = [...level.keys()];
    const [cis, rels] = await Promise.all([
      tx.configurationItem.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, ciClass: true, criticality: true, status: true } }),
      tx.ciRelationship.findMany({ where: { fromId: { in: ids }, toId: { in: ids } }, select: { fromId: true, toId: true, type: true } }),
    ]);
    return {
      nodes: cis
        .map((c) => ({ id: c.id, name: c.name, ciClass: c.ciClass as CiClass, criticality: c.criticality, status: c.status, level: level.get(c.id) ?? 0 }))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)),
      edges: rels.map((r) => ({ fromId: r.fromId, toId: r.toId, type: r.type as CiRelationType })),
    };
  });
}

/** Business services that depend, directly or not, on any of these CIs (inside a transaction). */
export async function impactedServices(tx: Tx, ciIds: readonly string[]): Promise<Array<{ id: string; name: string; criticality: string }>> {
  if (!ciIds.length) return [];
  return tx.$queryRaw<Array<{ id: string; name: string; criticality: string }>>`
    WITH RECURSIVE down(id, depth) AS (
      SELECT unnest(${[...ciIds]}::uuid[]), 0
      UNION
      SELECT r.from_id, d.depth + 1 FROM app.ci_relationship r JOIN down d ON r.to_id = d.id WHERE d.depth < 10
    )
    SELECT DISTINCT c.id, c.name, c.criticality::text AS criticality
      FROM down JOIN app.configuration_item c ON c.id = down.id
     WHERE c.ci_class = 'business_service'
     ORDER BY c.name`;
}

// ─── Listing and detail ──────────────────────────────────────────────────────

export interface CiFilter {
  q?: string;
  ciClass?: CiClass;
  environment?: string;
  status?: string;
  criticality?: string;
  noOwner?: boolean;
  stale?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CiListItem {
  id: string;
  name: string;
  ciClass: CiClass;
  environment: string;
  criticality: string;
  status: string;
  ownerName: string | null;
  supportGroupName: LocalizedText | null;
  securityRelevant: boolean;
  lastReconciledAt: string | null;
  reconciled: boolean;
}

export async function listCis(ctx: RequestContext, filter: CiFilter = {}, now: Date = new Date()): Promise<{ items: CiListItem[]; total: number }> {
  requirePermission(ctx, "itsm.cmdb:read");
  const pageSize = Math.min(filter.pageSize ?? 50, 200);
  const page = Math.max(filter.page ?? 1, 1);
  return withContext(ctx, async (tx) => {
    const fresh = new Date(now.getTime() - (await tenantSettings(tx, ctx.tenantId)).itsm.reconcileFreshDays * 86_400_000);
    const where: Prisma.ConfigurationItemWhereInput = {
      ...(filter.q ? { OR: [{ name: { contains: filter.q, mode: "insensitive" } }, { description: { contains: filter.q, mode: "insensitive" } }] } : {}),
      ...(filter.ciClass ? { ciClass: filter.ciClass } : {}),
      ...(filter.environment ? { environment: filter.environment as CiRow["environment"] } : {}),
      ...(filter.status ? { status: filter.status as CiRow["status"] } : {}),
      ...(filter.criticality ? { criticality: filter.criticality as CiRow["criticality"] } : {}),
      ...(filter.noOwner ? { ownerId: null } : {}),
      ...(filter.stale ? { OR: [{ lastReconciledAt: null }, { lastReconciledAt: { lt: fresh } }], ciClass: { notIn: ["business_service", "application"] } } : {}),
    };
    const [rows, total] = await Promise.all([
      tx.configurationItem.findMany({ where, orderBy: [{ ciClass: "asc" }, { name: "asc" }], skip: (page - 1) * pageSize, take: pageSize }),
      tx.configurationItem.count({ where }),
    ]);
    const { people, groups } = await namesFor(tx, rows.map((r) => r.ownerId), rows.map((r) => r.supportGroupId));
    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        ciClass: r.ciClass as CiClass,
        environment: r.environment,
        criticality: r.criticality,
        status: r.status,
        ownerName: r.ownerId ? (people.get(r.ownerId) ?? null) : null,
        supportGroupName: r.supportGroupId ? (groups.get(r.supportGroupId)?.name ?? null) : null,
        securityRelevant: r.securityRelevant,
        lastReconciledAt: r.lastReconciledAt?.toISOString() ?? null,
        reconciled: !!r.lastReconciledAt && r.lastReconciledAt >= fresh,
      })),
    };
  });
}

/** Short search for pickers (services, CIs on an incident or change). */
export async function searchCis(ctx: RequestContext, q: string, opts: { ciClass?: CiClass; limit?: number } = {}): Promise<Array<{ id: string; name: string; ciClass: CiClass }>> {
  if (!hasPermission(ctx, "itsm.cmdb:read") && !hasPermission(ctx, "itsm.request:submit")) requirePermission(ctx, "itsm.cmdb:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.configurationItem.findMany({
      where: { status: { not: "retired" }, ...(opts.ciClass ? { ciClass: opts.ciClass } : {}), ...(q.trim() ? { name: { contains: q.trim(), mode: "insensitive" } } : {}) },
      select: { id: true, name: true, ciClass: true },
      orderBy: { name: "asc" },
      take: Math.min(opts.limit ?? 20, 100),
    });
    return rows.map((r) => ({ ...r, ciClass: r.ciClass as CiClass }));
  });
}

export interface CiDetail extends CiListItem {
  ownerId: string | null;
  supportGroupId: string | null;
  attributes: Record<string, string | number | boolean>;
  description: string | null;
  sourceSystem: string | null;
  outgoing: Array<{ id: string; type: CiRelationType; ciId: string; ciName: string; ciClass: CiClass }>;
  incoming: Array<{ id: string; type: CiRelationType; ciId: string; ciName: string; ciClass: CiClass }>;
  services: Array<{ id: string; name: string; criticality: string }>;
  openIncidents: Array<{ id: string; ref: string; title: string; priority: number; status: string }>;
  changes: Array<{ id: string; ref: string; title: string; status: string; plannedStart: string | null }>;
  pendingPatches: Array<{ id: string; ref: string; reference: string; severity: string; status: string }>;
  activity: ActivityView[];
  tags: ControlTagView[];
  can: { manage: boolean };
}

export async function getCi(ctx: RequestContext, id: string, now: Date = new Date()): Promise<CiDetail> {
  requirePermission(ctx, "itsm.cmdb:read");
  return withContext(ctx, async (tx) => {
    const ci = await tx.configurationItem.findUnique({
      where: { id },
      include: {
        outgoing: { include: { to: { select: { id: true, name: true, ciClass: true } } } },
        incoming: { include: { from: { select: { id: true, name: true, ciClass: true } } } },
      },
    });
    if (!ci) throw new NotFoundError("Configuration item");
    const fresh = new Date(now.getTime() - (await tenantSettings(tx, ctx.tenantId)).itsm.reconcileFreshDays * 86_400_000);
    const [incidents, changes, deployments, services, activity, tags] = await Promise.all([
      tx.incident.findMany({
        where: { OR: [{ serviceId: id }, { cis: { some: { ciId: id } } }], status: { in: [...OPEN_INCIDENT_STATUSES] } },
        select: { id: true, number: true, title: true, priority: true, status: true },
        orderBy: [{ priority: "asc" }, { openedAt: "desc" }],
        take: 20,
      }),
      tx.changeRequest.findMany({
        where: { cis: { some: { ciId: id } } },
        select: { id: true, number: true, title: true, status: true, plannedStart: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      tx.patchDeployment.findMany({
        where: { ciId: id, status: { in: ["pending", "failed"] }, patch: { status: { in: ["open", "in_progress"] } } },
        select: { patch: { select: { id: true, number: true, reference: true, severity: true, status: true } } },
        take: 20,
      }),
      ci.ciClass === "business_service" ? Promise.resolve([]) : impactedServices(tx, [id]),
      activityOf(tx, "ci", id),
      tagsOf(tx, "ci", id),
    ]);
    const { people, groups } = await namesFor(tx, [ci.ownerId], [ci.supportGroupId]);
    return {
      id: ci.id,
      name: ci.name,
      ciClass: ci.ciClass as CiClass,
      environment: ci.environment,
      criticality: ci.criticality,
      status: ci.status,
      ownerId: ci.ownerId,
      ownerName: ci.ownerId ? (people.get(ci.ownerId) ?? null) : null,
      supportGroupId: ci.supportGroupId,
      supportGroupName: ci.supportGroupId ? (groups.get(ci.supportGroupId)?.name ?? null) : null,
      securityRelevant: ci.securityRelevant,
      lastReconciledAt: ci.lastReconciledAt?.toISOString() ?? null,
      reconciled: !!ci.lastReconciledAt && ci.lastReconciledAt >= fresh,
      attributes: (ci.attributes as Record<string, string | number | boolean>) ?? {},
      description: ci.description,
      sourceSystem: ci.sourceSystem,
      outgoing: ci.outgoing.map((r) => ({ id: r.id, type: r.type as CiRelationType, ciId: r.to.id, ciName: r.to.name, ciClass: r.to.ciClass as CiClass })),
      incoming: ci.incoming.map((r) => ({ id: r.id, type: r.type as CiRelationType, ciId: r.from.id, ciName: r.from.name, ciClass: r.from.ciClass as CiClass })),
      services,
      openIncidents: incidents.map((i) => ({ id: i.id, ref: itsmRef("incident", i.number), title: i.title, priority: i.priority, status: i.status })),
      changes: changes.map((c) => ({ id: c.id, ref: itsmRef("change", c.number), title: c.title, status: c.status, plannedStart: c.plannedStart?.toISOString() ?? null })),
      pendingPatches: deployments.map((d) => ({ id: d.patch.id, ref: itsmRef("patch", d.patch.number), reference: d.patch.reference, severity: d.patch.severity, status: d.patch.status })),
      activity,
      tags,
      can: { manage: hasPermission(ctx, "itsm.cmdb:manage") },
    };
  });
}

// ─── Reconciliation ──────────────────────────────────────────────────────────

/** Discovery covers infrastructure; services and applications are kept by hand. */
const discoverable = (c: CmdbRecord) => c.ciClass !== "business_service" && c.ciClass !== "application";

const ReconcileSchema = z.object({
  source: z.string().trim().min(2).max(60),
  fileName: z.string().trim().max(200).nullable().default(null),
  csv: z.string().min(1).max(5_000_000),
});

export interface ReconciliationView {
  id: string;
  source: string;
  fileName: string | null;
  total: number;
  matched: number;
  drifted: number;
  missing: number;
  unknown: number;
  applied: boolean;
  runByName: string | null;
  createdAt: string;
  report: ReconcileReport & { errors: string[] };
}

/** Compares a discovery export with the CMDB and stores the result. Nothing changes until it is applied. */
export async function runReconciliation(ctx: RequestContext, raw: z.input<typeof ReconcileSchema>): Promise<ReconciliationView> {
  requirePermission(ctx, "itsm.cmdb:manage");
  const input = ReconcileSchema.parse(raw);
  const parsed = parseCsv(input.csv);
  if (!parsed.rows.length) throw new ValidationError(parsed.errors[0] ?? "The file has no rows", { field: "csv", errors: parsed.errors });
  return withContext(ctx, async (tx) => {
    const cis = await tx.configurationItem.findMany({
      where: { status: { not: "retired" } },
      select: { id: true, name: true, ciClass: true, environment: true, status: true, attributes: true },
    });
    const report = reconcile(
      cis.map((c) => ({ ...c, attributes: (c.attributes as Record<string, unknown>) ?? {} })),
      parsed.rows,
      discoverable,
    );
    const full = { ...report, errors: parsed.errors.slice(0, 200) };
    const driftedCis = new Set(report.drifted.map((d) => d.ciId)).size;
    const row = await tx.cmdbReconciliation.create({
      data: {
        id: newId(),
        tenantId: ctx.tenantId,
        source: input.source,
        fileName: input.fileName,
        total: report.total,
        matched: report.matched.length,
        drifted: driftedCis,
        missing: report.missing.length,
        unknown: report.unknown.length,
        report: full as object,
        runById: ctx.membershipId ?? null,
      },
    });
    return view(row, full, null);
  });
}

function view(row: Prisma.CmdbReconciliationGetPayload<object>, report: ReconcileReport & { errors: string[] }, runByName: string | null): ReconciliationView {
  return {
    id: row.id,
    source: row.source,
    fileName: row.fileName,
    total: row.total,
    matched: row.matched,
    drifted: row.drifted,
    missing: row.missing,
    unknown: row.unknown,
    applied: row.applied,
    runByName,
    createdAt: row.createdAt.toISOString(),
    report,
  };
}

const FIELD_TO_COLUMN: Record<Drift["field"], "ciClass" | "environment" | "status" | null> = {
  name: null,
  ci_class: "ciClass",
  environment: "environment",
  status: "status",
  ip: null,
  os: null,
  version: null,
};

/**
 * Applies a reconciliation: drifted fields take the discovered values (invalid values are
 * skipped and reported), and matched and drifted CIs are stamped as reconciled.
 */
export async function applyReconciliation(ctx: RequestContext, id: string, at: Date = new Date()): Promise<{ updated: number; stamped: number; skipped: Drift[] }> {
  requirePermission(ctx, "itsm.cmdb:manage");
  return withContext(ctx, async (tx) => {
    await tx.$queryRaw`SELECT id FROM app.cmdb_reconciliation WHERE id = ${id}::uuid FOR UPDATE`;
    const run = await tx.cmdbReconciliation.findUnique({ where: { id } });
    if (!run) throw new NotFoundError("Reconciliation");
    if (run.applied) throw new ConflictError("This reconciliation has already been applied");
    const report = run.report as unknown as ReconcileReport;
    const skipped: Drift[] = [];
    const byCi = new Map<string, Drift[]>();
    for (const d of report.drifted) byCi.set(d.ciId, [...(byCi.get(d.ciId) ?? []), d]);
    let updated = 0;
    for (const [ciId, drifts] of byCi) {
      const ci = await tx.configurationItem.findUnique({ where: { id: ciId } });
      if (!ci) continue;
      const data: Prisma.ConfigurationItemUpdateInput = {};
      const attributes = { ...((ci.attributes as Record<string, unknown>) ?? {}) };
      for (const d of drifts) {
        const column = FIELD_TO_COLUMN[d.field];
        const value = d.discovered.toLowerCase();
        if (column === "ciClass" && (CI_CLASSES as readonly string[]).includes(value)) data.ciClass = value as CiRow["ciClass"];
        else if (column === "environment" && (CI_ENVIRONMENTS as readonly string[]).includes(value)) data.environment = value as CiRow["environment"];
        else if (column === "status" && (CI_STATUSES as readonly string[]).includes(value)) data.status = value as CiRow["status"];
        else if (!column) attributes[d.field] = d.discovered;
        else skipped.push(d);
      }
      await tx.configurationItem.update({ where: { id: ciId }, data: { ...data, attributes: attributes as object, lastReconciledAt: at, sourceSystem: run.source } });
      await logActivity(tx, ctx.tenantId, {
        recordType: "ci",
        recordId: ciId,
        kind: "update",
        data: { reconciliation: id, fields: drifts.filter((d) => !skipped.includes(d)).map((d) => ({ field: d.field, from: d.cmdb, to: d.discovered })) },
        authorId: ctx.membershipId,
        at,
      });
      updated++;
    }
    const matchedNames = report.matched;
    const { count: stamped } = matchedNames.length
      ? await tx.configurationItem.updateMany({ where: { name: { in: matchedNames }, status: { not: "retired" } }, data: { lastReconciledAt: at } })
      : { count: 0 };
    await tx.cmdbReconciliation.update({ where: { id }, data: { applied: true } });
    return { updated, stamped: stamped + updated, skipped };
  });
}

export async function listReconciliations(ctx: RequestContext, limit = 20): Promise<ReconciliationView[]> {
  requirePermission(ctx, "itsm.cmdb:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.cmdbReconciliation.findMany({ orderBy: { createdAt: "desc" }, take: Math.min(limit, 100) });
    const { people } = await namesFor(tx, rows.map((r) => r.runById), []);
    return rows.map((r) => view(r, r.report as unknown as ReconcileReport & { errors: string[] }, r.runById ? (people.get(r.runById) ?? null) : null));
  });
}

export interface CmdbHealth {
  total: number;
  byClass: Array<{ ciClass: CiClass; count: number }>;
  withOwner: number;
  discoverable: number;
  reconciled: number;
  services: number;
  servicesMapped: number;
}

/** CMDB quality at a glance: owners, reconciliation freshness and service mapping. */
export async function cmdbHealth(ctx: RequestContext, now: Date = new Date()): Promise<CmdbHealth> {
  requirePermission(ctx, "itsm.cmdb:read");
  return withContext(ctx, async (tx) => {
    const fresh = new Date(now.getTime() - (await tenantSettings(tx, ctx.tenantId)).itsm.reconcileFreshDays * 86_400_000);
    const active = { status: { not: "retired" as const } };
    const infra = { ...active, ciClass: { notIn: ["business_service", "application"] as CiRow["ciClass"][] } };
    const [byClass, withOwner, disc, reconciled, services, mapped] = await Promise.all([
      tx.configurationItem.groupBy({ by: ["ciClass"], where: active, _count: { _all: true } }),
      tx.configurationItem.count({ where: { ...active, ownerId: { not: null } } }),
      tx.configurationItem.count({ where: infra }),
      tx.configurationItem.count({ where: { ...infra, lastReconciledAt: { gte: fresh } } }),
      tx.configurationItem.count({ where: { ...active, ciClass: "business_service" } }),
      tx.configurationItem.count({ where: { ...active, ciClass: "business_service", outgoing: { some: {} } } }),
    ]);
    return {
      total: byClass.reduce((n, c) => n + c._count._all, 0),
      byClass: byClass.map((c) => ({ ciClass: c.ciClass as CiClass, count: c._count._all })).sort((a, b) => CI_CLASSES.indexOf(a.ciClass) - CI_CLASSES.indexOf(b.ciClass)),
      withOwner,
      discoverable: disc,
      reconciled,
      services,
      servicesMapped: mapped,
    };
  });
}

