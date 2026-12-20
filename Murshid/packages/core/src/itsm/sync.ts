import { createHash } from "node:crypto";
import { withTenant, type Tx } from "@murshid/db";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_RESPONDED,
  INCIDENT_STATUSES,
  localDate,
  newId,
  priorityFor,
  RESOLUTION_CODES,
  type ItsmRecordType,
} from "@murshid/shared";
import { z } from "zod";
import { requirePermission, withContext, type RequestContext } from "../context";
import { nextNumbers } from "../tasks";
import { tagByRules } from "./bridge";
import { changeFacts } from "./changes";
import { ciFacts } from "./cmdb";
import { groupIdByCode, logActivity, systemContext, tenantSettings } from "./common";
import { incidentFacts } from "./incidents";
import { patchFacts, isOverdue } from "./patches";
import { problemFacts } from "./problems";
import { requestFacts } from "./requests";
import { startSla, syncSla } from "./sla";

/**
 * External ITSM tools (PLAN 4.10, 6.2). An adapter reads records from a tool such as ServiceNow
 * or Jira Service Management and maps them to the shape below; the sync stores them as Murshid
 * records with an ExternalRecordRef, so they feed the SLA engine, the bridge and the KPIs like
 * native ones. Imported records are read-only in Murshid: the tool they come from stays the
 * system of record. The HTTP adapters live in core/integrations; the in-memory one is for tests.
 */

export const ExternalIncidentSchema = z.object({
  externalId: z.string().min(1).max(100),
  /** The tool's own number (INC0010023, ITSM-42), shown next to the record. */
  externalKey: z.string().max(100).nullable().default(null),
  /** Link to the record in the tool. */
  url: z.url().max(2000).nullable().default(null),
  title: z.string().trim().min(1).max(300),
  description: z.string().max(8000).nullable().default(null),
  category: z.enum(INCIDENT_CATEGORIES).default("service"),
  impact: z.number().int().min(1).max(3),
  urgency: z.number().int().min(1).max(3),
  status: z.enum(INCIDENT_STATUSES),
  openedAt: z.coerce.date(),
  respondedAt: z.coerce.date().nullable().default(null),
  resolvedAt: z.coerce.date().nullable().default(null),
  closedAt: z.coerce.date().nullable().default(null),
  resolutionCode: z.enum(RESOLUTION_CODES).nullable().default(null),
  resolutionNotes: z.string().max(4000).nullable().default(null),
  groupCode: z.string().max(60).nullable().default(null),
});
export type ExternalIncident = z.input<typeof ExternalIncidentSchema>;

/** A record the adapter read but could not map (unknown status, missing field). */
export interface RecordFailure {
  externalId: string;
  error: string;
}

export function isRecordFailure(x: unknown): x is RecordFailure {
  return typeof x === "object" && x !== null && "error" in x && typeof (x as RecordFailure).error === "string";
}

export interface ItsmAdapter {
  /** servicenow | jira_sm | fake */
  readonly source: string;
  /** Incidents changed since `since` (all of them when null), oldest change first. */
  incidents(since: Date | null): AsyncIterable<ExternalIncident | RecordFailure>;
}

/** An adapter over a list in memory: for tests, demos and as the template for real adapters. */
export class InMemoryItsmAdapter implements ItsmAdapter {
  private readonly records = new Map<string, ExternalIncident & { changedAt: Date }>();
  constructor(readonly source = "fake") {}

  put(record: ExternalIncident, changedAt: Date = new Date()): void {
    this.records.set(record.externalId, { ...record, changedAt });
  }

  async *incidents(since: Date | null): AsyncIterable<ExternalIncident> {
    for (const { changedAt, ...r } of this.records.values()) if (!since || changedAt > since) yield r;
  }
}

export interface SyncResult {
  runId: string;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  errors: Array<{ externalId: string; message: string }>;
  /** Set when the run stopped early (the tool could not be reached). */
  error: string | null;
}

export interface SyncOptions {
  /** The connection this run is for; its last good run sets the watermark. */
  connectionId?: string | null;
  trigger?: "schedule" | "manual";
  triggeredById?: string | null;
  now?: Date;
}

function hashOf(record: unknown): string {
  return createHash("sha256").update(JSON.stringify(record)).digest("hex");
}

async function importIncident(tx: Tx, tenantId: string, source: string, rec: z.output<typeof ExternalIncidentSchema>, hash: string, now: Date): Promise<"created" | "updated" | "unchanged"> {
  const ref = await tx.externalRecordRef.findUnique({
    where: { tenantId_source_recordType_externalId: { tenantId, source, recordType: "incident", externalId: rec.externalId } },
  });
  if (ref?.hash === hash) return "unchanged";
  const settings = await tenantSettings(tx, tenantId);
  const priority = priorityFor(rec.impact, rec.urgency, settings.itsm.priorityMatrix);
  const groupId = rec.groupCode ? await groupIdByCode(tx, rec.groupCode) : null;
  const data = {
    title: rec.title,
    description: rec.description,
    category: rec.category,
    impact: rec.impact,
    urgency: rec.urgency,
    priority,
    status: rec.status,
    groupId,
    openedAt: rec.openedAt,
    respondedAt: rec.respondedAt ?? (INCIDENT_RESPONDED.includes(rec.status) ? (rec.resolvedAt ?? null) : null),
    resolvedAt: rec.resolvedAt,
    closedAt: rec.closedAt,
    resolutionCode: rec.resolutionCode,
    resolutionNotes: rec.resolutionNotes,
  };
  const link = { externalKey: rec.externalKey, url: rec.url };

  if (!ref) {
    const id = newId();
    const number = await nextNumbers(tx, tenantId, "incident");
    const row = await tx.incident.create({ data: { id, tenantId, number, channel: "monitoring", ...data, createdAt: rec.openedAt } });
    await tx.externalRecordRef.create({ data: { id: newId(), tenantId, source, externalId: rec.externalId, recordType: "incident", recordId: id, hash, syncedAt: now, ...link } });
    await startSla(tx, tenantId, { recordType: "incident", recordId: id, priority, serviceId: null, status: "new" }, rec.openedAt);
    if (data.respondedAt) await syncSla(tx, "incident", id, { status: "in_progress", responded: true }, data.respondedAt);
    if (rec.resolvedAt) await syncSla(tx, "incident", id, { status: "resolved", responded: true, resolved: true }, rec.resolvedAt);
    if (rec.status === "cancelled") await syncSla(tx, "incident", id, { status: "cancelled", cancelled: true }, rec.closedAt ?? now);
    else if (!rec.resolvedAt && rec.status !== "new") await syncSla(tx, "incident", id, { status: rec.status }, now);
    await logActivity(tx, tenantId, { recordType: "incident", recordId: id, kind: "system", data: { imported: source, externalId: rec.externalKey ?? rec.externalId }, at: now });
    await tagByRules(tx, tenantId, "incident", id, incidentFacts(row));
    return "created";
  }

  const before = await tx.incident.findUniqueOrThrow({ where: { id: ref.recordId } });
  const row = await tx.incident.update({ where: { id: ref.recordId }, data });
  if (!before.respondedAt && data.respondedAt) await syncSla(tx, "incident", row.id, { status: rec.status, responded: true }, data.respondedAt);
  if (!before.resolvedAt && rec.resolvedAt) await syncSla(tx, "incident", row.id, { status: "resolved", responded: true, resolved: true }, rec.resolvedAt);
  if (before.resolvedAt && !rec.resolvedAt) await syncSla(tx, "incident", row.id, { status: rec.status, reopened: true }, now);
  await tx.externalRecordRef.update({ where: { id: ref.id }, data: { hash, syncedAt: now, ...link } });
  await logActivity(tx, tenantId, {
    recordType: "incident",
    recordId: row.id,
    kind: "system",
    data: { synced: source, ...(before.status !== row.status ? { from: before.status, to: row.status } : {}) },
    at: now,
  });
  await tagByRules(tx, tenantId, "incident", row.id, incidentFacts(row));
  return "updated";
}

/**
 * Pulls incidents from an adapter into a tenant. Each record is imported in its own transaction,
 * so one bad record fails alone; the run is logged in SyncRun. The watermark is the start of the
 * last run that finished with no failures, so a failed record is read again next time.
 */
export async function syncIncidents(tenantId: string, adapter: ItsmAdapter, options: SyncOptions = {}): Promise<SyncResult> {
  const ctx = systemContext(tenantId);
  const now = options.now ?? new Date();
  const connectionId = options.connectionId ?? null;
  const last = await withTenant(ctx, (tx) =>
    tx.syncRun.findFirst({
      where: { source: adapter.source, recordType: "incident", connectionId, finishedAt: { not: null }, failed: 0, error: null },
      orderBy: { startedAt: "desc" },
    }),
  );
  const since = last?.startedAt ?? null;
  const runId = newId();
  await withTenant(ctx, (tx) =>
    tx.syncRun.create({
      data: {
        id: runId,
        tenantId,
        source: adapter.source,
        recordType: "incident",
        connectionId,
        trigger: options.trigger ?? "schedule",
        triggeredById: options.triggeredById ?? null,
        since,
        startedAt: now,
      },
    }),
  );
  const result: SyncResult = { runId, created: 0, updated: 0, unchanged: 0, failed: 0, errors: [], error: null };
  const fail = (externalId: string, message: string) => {
    result.failed++;
    if (result.errors.length < 100) result.errors.push({ externalId, message: message.slice(0, 300) });
  };
  try {
    for await (const raw of adapter.incidents(since)) {
      if (isRecordFailure(raw)) {
        fail(raw.externalId, raw.error);
        continue;
      }
      const externalId = String((raw as { externalId?: unknown }).externalId ?? "?");
      try {
        const rec = ExternalIncidentSchema.parse(raw);
        const outcome = await withTenant(ctx, (tx) => importIncident(tx, tenantId, adapter.source, rec, hashOf(rec), now));
        result[outcome]++;
      } catch (error) {
        fail(externalId, error instanceof Error ? error.message : String(error));
      }
    }
  } catch (error) {
    result.error = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
  }
  await withTenant(ctx, (tx) =>
    tx.syncRun.update({
      where: { id: runId },
      data: {
        finishedAt: new Date(),
        created: result.created,
        updated: result.updated,
        unchanged: result.unchanged,
        failed: result.failed,
        errors: result.errors,
        error: result.error,
      },
    }),
  );
  return result;
}

/** The external tool a record came from, if it was imported (imported records are read-only). */
export async function importedFrom(tx: Tx, recordType: ItsmRecordType, recordId: string): Promise<string | null> {
  const ref = await tx.externalRecordRef.findUnique({ where: { recordType_recordId: { recordType, recordId } }, select: { source: true } });
  return ref?.source ?? null;
}

/** Where an imported record lives in its tool: source, number and link (null for native records). */
export async function externalLink(
  tx: Tx,
  recordType: ItsmRecordType,
  recordId: string,
): Promise<{ source: string; externalKey: string | null; url: string | null } | null> {
  return tx.externalRecordRef.findUnique({
    where: { recordType_recordId: { recordType, recordId } },
    select: { source: true, externalKey: true, url: true },
  });
}

// ─── Re-tagging ──────────────────────────────────────────────────────────────

const RETAG_TYPES = ["incident", "problem", "change", "request", "patch", "ci"] as const;

/** Applies the current bridge rules to every record of the given types (inside a transaction). */
export async function retagAllIn(tx: Tx, tenantId: string, types: readonly ItsmRecordType[] = RETAG_TYPES, now: Date = new Date()): Promise<number> {
  let n = 0;
  if (types.includes("incident"))
    for (const r of await tx.incident.findMany()) {
      await tagByRules(tx, tenantId, "incident", r.id, incidentFacts(r));
      n++;
    }
  if (types.includes("problem"))
    for (const r of await tx.problem.findMany()) {
      await tagByRules(tx, tenantId, "problem", r.id, problemFacts(r));
      n++;
    }
  if (types.includes("change"))
    for (const r of await tx.changeRequest.findMany()) {
      await tagByRules(tx, tenantId, "change", r.id, changeFacts(r));
      n++;
    }
  if (types.includes("request"))
    for (const r of await tx.serviceRequest.findMany({ include: { item: true } })) {
      await tagByRules(tx, tenantId, "request", r.id, requestFacts(r, r.item));
      n++;
    }
  if (types.includes("patch")) {
    const today = localDate(now, (await tenantSettings(tx, tenantId)).timeZone);
    for (const r of await tx.patch.findMany()) {
      await tagByRules(tx, tenantId, "patch", r.id, patchFacts(r, isOverdue(r, today)));
      n++;
    }
  }
  if (types.includes("ci"))
    for (const r of await tx.configurationItem.findMany()) {
      await tagByRules(tx, tenantId, "ci", r.id, ciFacts(r));
      n++;
    }
  return n;
}

/** Re-tags records after bridge rules changed (the admin page runs it after saveBridgeRule). */
export async function retagAll(ctx: RequestContext, types: readonly ItsmRecordType[] = RETAG_TYPES): Promise<number> {
  requirePermission(ctx, "kpi:manage");
  return withContext(ctx, (tx) => retagAllIn(tx, ctx.tenantId, types), { timeoutMs: 300_000, reason: "Compliance bridge re-tagging" });
}
