import { withTenant } from "@murshid/db";
import { checkUrl, HTTP_ERROR_CODES, IntegrationHttpError, snValue, type HttpErrorCode } from "@murshid/integrations";
import { newId } from "@murshid/shared";
import { z } from "zod";
import { integrationHttpPolicy } from "../channels";
import { config } from "../config";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";
import { syncIncidents, type ItsmAdapter, type SyncResult } from "../itsm";
import { logger } from "../logger";
import { keyRing, seal } from "../secrets";
import { aadFor, ConfigProblem, graphClient, jiraClient, serviceNowClient, teamsWebhookChannel, type ConnectionRow } from "./clients";
import { jiraFields, jiraToIncident, serviceNowToIncident } from "./mapping";
import {
  INTEGRATION_KINDS,
  ITSM_KINDS,
  parseSettings,
  SETTINGS_SCHEMAS,
  type GraphSettings,
  type IntegrationKind,
} from "./settings";

export * from "./settings";
export { jiraToIncident, serviceNowToIncident, jiraFields } from "./mapping";
export { syncCalendars, type CalendarSyncResult } from "./calendar";

/**
 * Integration connections (PLAN 6.2, 6.3; ADR 0025). One connection per kind per tenant. Tenant
 * Admins (integration:manage) configure them; the secret is sealed with the deployment's key
 * ring and bound to the connection, so it can't be read back or moved.
 */

export interface SyncRunView {
  id: string;
  trigger: string;
  startedAt: Date;
  finishedAt: Date | null;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  error: string | null;
  errors: Array<{ externalId: string; message: string }>;
}

export interface ConnectionView {
  id: string;
  kind: IntegrationKind;
  name: string;
  baseUrl: string | null;
  settings: Record<string, unknown>;
  hasSecret: boolean;
  enabled: boolean;
  lastTestAt: Date | null;
  lastTestOk: boolean | null;
  /** "<code>: <detail>"; the code is ok, config or an HTTP_ERROR_CODES value. */
  lastTestMessage: string | null;
  updatedAt: Date;
  lastRun: SyncRunView | null;
}

export interface IntegrationsOverview {
  connections: Partial<Record<IntegrationKind, ConnectionView>>;
  /** Whether the server can store secrets (SECRETS_KEYRING is set). */
  secretsConfigured: boolean;
  /** The server's TEAMS_MODE: notifications reach Teams only in "webhook" mode. */
  teamsMode: "webhook" | "stub" | "off";
}


function runView(r: {
  id: string;
  trigger: string;
  startedAt: Date;
  finishedAt: Date | null;
  created: number;
  updated: number;
  unchanged: number;
  failed: number;
  error: string | null;
  errors: unknown;
}): SyncRunView {
  return {
    id: r.id,
    trigger: r.trigger,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    created: r.created,
    updated: r.updated,
    unchanged: r.unchanged,
    failed: r.failed,
    error: r.error,
    errors: Array.isArray(r.errors) ? (r.errors as SyncRunView["errors"]) : [],
  };
}

function view(row: ConnectionRow, lastRun: SyncRunView | null): ConnectionView {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    baseUrl: row.baseUrl,
    settings: parseSettings(row.kind, row.settings) as Record<string, unknown>,
    hasSecret: row.secret != null,
    enabled: row.enabled,
    lastTestAt: row.lastTestAt,
    lastTestOk: row.lastTestOk,
    lastTestMessage: row.lastTestMessage,
    updatedAt: row.updatedAt,
    lastRun,
  };
}

export async function getIntegrations(ctx: RequestContext): Promise<IntegrationsOverview> {
  requirePermission(ctx, "integration:manage");
  return withContext(ctx, async (tx) => {
    const rows = await tx.integrationConnection.findMany({ orderBy: { kind: "asc" } });
    const connections: IntegrationsOverview["connections"] = {};
    for (const row of rows) {
      const last = await tx.syncRun.findFirst({ where: { connectionId: row.id }, orderBy: { startedAt: "desc" } });
      connections[row.kind] = view(row, last ? runView(last) : null);
    }
    return { connections, secretsConfigured: !!keyRing(), teamsMode: config().TEAMS_MODE };
  });
}

export async function listSyncRuns(ctx: RequestContext, kind: IntegrationKind, limit = 20): Promise<SyncRunView[]> {
  requirePermission(ctx, "integration:manage");
  return withContext(ctx, async (tx) => {
    const conn = await tx.integrationConnection.findFirst({ where: { kind } });
    if (!conn) return [];
    const runs = await tx.syncRun.findMany({ where: { connectionId: conn.id }, orderBy: { startedAt: "desc" }, take: Math.min(limit, 100) });
    return runs.map(runView);
  });
}

export const SaveConnectionSchema = z.object({
  kind: z.enum(INTEGRATION_KINDS),
  name: z.string().trim().min(1).max(120),
  baseUrl: z.url().max(500).nullable().default(null),
  settings: z.record(z.string(), z.unknown()).default({}),
  /** A new secret; empty or missing keeps the stored one. */
  secret: z.string().max(4000).optional(),
  enabled: z.boolean().default(true),
});

const NEEDS_BASE_URL: readonly IntegrationKind[] = ["servicenow", "jira_sm"];

export async function saveConnection(ctx: RequestContext, raw: z.input<typeof SaveConnectionSchema>): Promise<ConnectionView> {
  requirePermission(ctx, "integration:manage");
  const input = SaveConnectionSchema.parse(raw);
  const settings = SETTINGS_SCHEMAS[input.kind].parse(input.settings);
  const policy = integrationHttpPolicy();
  if (NEEDS_BASE_URL.includes(input.kind) && !input.baseUrl) throw new ValidationError("This connection needs the instance URL");
  const baseUrl = NEEDS_BASE_URL.includes(input.kind) ? input.baseUrl : null;
  try {
    if (baseUrl) checkUrl(baseUrl, policy);
    if (input.kind === "microsoft_graph") {
      const g = settings as GraphSettings;
      checkUrl(g.authorityUrl, policy);
      checkUrl(g.graphUrl, policy);
    }
    if (input.kind === "teams_webhook" && input.secret) checkUrl(input.secret, policy);
  } catch (error) {
    if (error instanceof IntegrationHttpError) throw new ValidationError(`The URL is not allowed: ${error.message}`);
    throw error;
  }
  const secret = input.secret?.trim() ? input.secret.trim() : null;
  if (secret && !keyRing()) throw new ValidationError("Integration secrets need SECRETS_KEYRING to be configured on the server");

  return withContext(
    ctx,
    async (tx) => {
      const existing = await tx.integrationConnection.findFirst({ where: { kind: input.kind } });
      const id = existing?.id ?? newId();
      const sealed = secret ? seal({ value: secret }, aadFor(ctx.tenantId, id)) : undefined;
      const data = {
        name: input.name,
        baseUrl,
        settings: settings as object,
        enabled: input.enabled,
        ...(sealed ? { secret: sealed, secretKeyId: sealed.kid } : {}),
        // A changed endpoint or secret makes the last test meaningless.
        ...(sealed || baseUrl !== existing?.baseUrl ? { lastTestAt: null, lastTestOk: null, lastTestMessage: null } : {}),
      };
      const row = existing
        ? await tx.integrationConnection.update({ where: { id }, data })
        : await tx.integrationConnection.create({ data: { id, tenantId: ctx.tenantId, kind: input.kind, createdById: ctx.membershipId ?? null, ...data } });
      return view(row, null);
    },
    { reason: secret ? `Integration ${input.kind} saved with a new secret` : `Integration ${input.kind} saved` },
  );
}

export async function deleteConnection(ctx: RequestContext, kind: IntegrationKind): Promise<void> {
  requirePermission(ctx, "integration:manage");
  await withContext(
    ctx,
    async (tx) => {
      const conn = await tx.integrationConnection.findFirst({ where: { kind } });
      if (!conn) throw new NotFoundError("Integration");
      await tx.integrationConnection.delete({ where: { id: conn.id } });
    },
    { reason: `Integration ${kind} removed` },
  );
}

/** The ITSM adapter for a ServiceNow or Jira connection. */
export function itsmAdapterFor(row: ConnectionRow): ItsmAdapter {
  if (row.kind === "servicenow") {
    const s = parseSettings("servicenow", row.settings);
    const client = serviceNowClient(row, s);
    return {
      source: "servicenow",
      async *incidents(since) {
        for await (const r of client.changedSince(since)) yield serviceNowToIncident(r, s.mapping, client.recordUrl(snValue(r, "sys_id")));
      },
    };
  }
  if (row.kind === "jira_sm") {
    const s = parseSettings("jira_sm", row.settings);
    const client = jiraClient(row, s);
    return {
      source: "jira_sm",
      async *incidents(since) {
        const jql = client.jql(s.projectKey, s.issueTypes, since);
        for await (const issue of client.search(jql, jiraFields(s))) yield jiraToIncident(issue, s, client.issueUrl(issue.key));
      },
    };
  }
  throw new ValidationError("This connection does not import ITSM records");
}

function errorCode(error: unknown): { code: HttpErrorCode | "config" | "error"; detail: string } {
  if (error instanceof IntegrationHttpError) return { code: error.code, detail: error.message };
  if (error instanceof ConfigProblem) return { code: "config", detail: error.message };
  return { code: "error", detail: error instanceof Error ? error.message : String(error) };
}

export const TEST_RESULT_CODES = ["ok", "config", "error", ...HTTP_ERROR_CODES] as const;

export interface TestResult {
  ok: boolean;
  code: (typeof TEST_RESULT_CODES)[number];
  detail: string;
}

/** Calls the outside system with the stored settings and secret, and records the result. */
export async function testConnection(ctx: RequestContext, kind: IntegrationKind): Promise<TestResult> {
  requirePermission(ctx, "integration:manage");
  const row = await withContext(ctx, (tx) => tx.integrationConnection.findFirst({ where: { kind } }));
  if (!row) throw new NotFoundError("Integration");
  let result: TestResult;
  try {
    let detail = "";
    if (kind === "servicenow") {
      const s = parseSettings("servicenow", row.settings);
      const { total } = await serviceNowClient(row, s).test();
      detail = total == null ? s.table : `${s.table}: ${total}`;
    } else if (kind === "jira_sm") {
      const s = parseSettings("jira_sm", row.settings);
      const r = await jiraClient(row, s).test(s.projectKey);
      detail = `${r.account} · ${r.project}`;
    } else if (kind === "microsoft_graph") {
      const s = parseSettings("microsoft_graph", row.settings);
      const r = await graphClient(row, s).test(s.testMailbox || undefined);
      detail = r.calendar ? `${s.testMailbox}: ${r.calendar}` : "token";
    } else {
      // Tests the saved webhook itself, so an admin can check it before switching it on.
      const channel = teamsWebhookChannel(row);
      const me = ctx.membershipId
        ? await withContext(ctx, (tx) => tx.tenantMembership.findUnique({ where: { id: ctx.membershipId! }, select: { user: { select: { email: true, name: true } } } }))
        : null;
      await channel.send(me?.user.email ?? "admin@murshid.example", {
        title: "QUPETra: connection test",
        text: "This channel will receive QUPETra notifications. | ستصل إشعارات كيوبترا إلى هذه القناة.",
        link: "https://murshid.example",
        recipientName: me?.user.name ?? undefined,
      });
      detail = "posted";
    }
    result = { ok: true, code: "ok", detail };
  } catch (error) {
    const e = errorCode(error);
    result = { ok: false, code: e.code, detail: e.detail.slice(0, 500) };
  }
  await withContext(ctx, (tx) =>
    tx.integrationConnection.update({
      where: { id: row.id },
      data: { lastTestAt: new Date(), lastTestOk: result.ok, lastTestMessage: `${result.code}: ${result.detail}` },
    }),
  );
  return result;
}

/** Runs a sync now, from the admin page. Incremental after the first run. */
export async function syncNow(ctx: RequestContext, kind: IntegrationKind): Promise<SyncResult> {
  requirePermission(ctx, "integration:manage");
  if (!ITSM_KINDS.includes(kind)) throw new ValidationError("This connection does not import ITSM records");
  const row = await withContext(ctx, (tx) => tx.integrationConnection.findFirst({ where: { kind } }));
  if (!row) throw new NotFoundError("Integration");
  if (!row.enabled) throw new ValidationError("The connection is switched off");
  return runSync(row, "manual", ctx.membershipId ?? null);
}

async function runSync(row: ConnectionRow, trigger: "schedule" | "manual", triggeredById: string | null): Promise<SyncResult> {
  let adapter: ItsmAdapter;
  try {
    adapter = itsmAdapterFor(row);
  } catch (error) {
    // Record the failed start, so the history shows why nothing was imported.
    const failing: ItsmAdapter = {
      source: row.kind,
      // eslint-disable-next-line require-yield
      async *incidents() {
        throw error;
      },
    };
    adapter = failing;
  }
  const result = await syncIncidents(row.tenantId, adapter, { connectionId: row.id, trigger, triggeredById });
  logger().info(
    { tenantId: row.tenantId, kind: row.kind, created: result.created, updated: result.updated, failed: result.failed, error: result.error },
    "integration sync finished",
  );
  return result;
}

/**
 * Worker: syncs every enabled ITSM connection whose schedule is due. A run still going (started
 * in the last 30 minutes, not finished) is left alone.
 */
export async function syncDueConnections(tenantId: string, now: Date = new Date()): Promise<number> {
  const ctx = { tenantId, actorType: "system" as const };
  const due = await withTenant(ctx, async (tx) => {
    const rows = await tx.integrationConnection.findMany({ where: { tenantId, enabled: true, kind: { in: [...ITSM_KINDS] } } });
    const out: ConnectionRow[] = [];
    for (const row of rows) {
      if (!row.secret) continue;
      const s = parseSettings(row.kind as "servicenow" | "jira_sm", row.settings);
      if (!s.schedule.enabled) continue;
      const last = await tx.syncRun.findFirst({ where: { connectionId: row.id }, orderBy: { startedAt: "desc" } });
      if (last && !last.finishedAt && last.startedAt > new Date(now.getTime() - 30 * 60_000)) continue;
      if (last && last.startedAt > new Date(now.getTime() - s.schedule.everyMinutes * 60_000)) continue;
      out.push(row);
    }
    return out;
  });
  for (const row of due) await runSync(row, "schedule", null);
  return due.length;
}
