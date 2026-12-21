/**
 * Background worker: outbox relay, the event queue and scheduled maintenance.
 *
 *   pnpm dev:worker
 *
 * Jobs: heartbeat (read by /api/health/ready), outbox → BullMQ relay, the nightly audit
 * hash-chain verification, the per-tenant sweeps of Phase 3 (reminders, escalations, notification
 * deliveries) and of Phase 4 (SLA clocks, auto-closing incidents and requests, patch exceptions,
 * KPIs and monthly evidence packages) and of Phase 5 (the dashboards' daily rollups). Each sweep
 * is idempotent and claims rows with SKIP LOCKED or rewrites its own rows, so several workers can
 * run them. On start, the worker loads the template library into the database (idempotent).
 */
import { config, createLogger } from "@murshid/core";
import { snapshotWorkload } from "@murshid/core/assignment";
import { sendWeeklyDigests } from "@murshid/core/digest";
import { expireEvidence } from "@murshid/core/evidence";
import { WORKER_HEARTBEAT_KEY } from "@murshid/core/health";
import { syncCalendars, syncDueConnections } from "@murshid/core/integrations";
import { runItsmReporting, sweepIncidents, sweepPatches, sweepRequests, sweepSla } from "@murshid/core/itsm";
import { forEachTenant, relayOutbox, verifyAllAuditChains, type OutboxMessage } from "@murshid/core/jobs";
import { closeLive, NOTIFICATIONS_CREATED, scheduleDeliveries, sendDueDeliveries } from "@murshid/core/notifications";
import { sweepEscalations, sweepReminders } from "@murshid/core/reminders";
import { rebuildRollup, snapshotMaturity } from "@murshid/core/reporting";
import { syncTemplateLibrary } from "@murshid/core/templates";
import { startTelemetry } from "@murshid/core/telemetry";
import { disconnectAll } from "@murshid/db";
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { Redis } from "ioredis";
import { writeFile } from "node:fs/promises";

const log = createLogger("murshid-worker");
process.env.MURSHID_SERVICE ??= "murshid-worker";

const EVENTS_QUEUE = "murshid-events";
const MAINTENANCE_QUEUE = "murshid-maintenance";
const RELAY_INTERVAL_MS = Number(process.env.OUTBOX_RELAY_INTERVAL_MS ?? 2000);
const HEARTBEAT_INTERVAL_MS = 10_000;
/** Optional file touched with every heartbeat (the Helm chart's liveness probe reads its age). */
const HEARTBEAT_FILE = process.env.WORKER_HEARTBEAT_FILE;

/** Event handlers by type; other events are acknowledged and logged. */
const handlers: Record<string, (message: OutboxMessage) => Promise<void>> = {
  [NOTIFICATIONS_CREATED]: async (m) => {
    const ids = (m.payload as { ids?: unknown }).ids;
    if (!m.tenantId || !Array.isArray(ids)) return;
    await scheduleDeliveries(m.tenantId, ids.filter((id): id is string => typeof id === "string"));
  },
};

/** Per-tenant jobs, run for every active tenant on an interval or a schedule (Riyadh time). */
type Sweep = { name: string; run: (tenantId: string) => Promise<number | Record<string, number>> } & (
  | { everyMs: number }
  | { pattern: string }
);
const SWEEPS: Sweep[] = [
  { name: "reminders-sweep", everyMs: 60_000, run: (tenantId) => sweepReminders(tenantId) },
  { name: "escalations-sweep", everyMs: 5 * 60_000, run: (tenantId) => sweepEscalations(tenantId) },
  // Catches deliveries held for quiet hours or waiting to retry.
  { name: "deliveries-sweep", everyMs: 60_000, run: async (tenantId) => ({ ...(await sendDueDeliveries(tenantId)) }) },
  // Daily, so each week's snapshot ends up holding that week's last load (burnout trends).
  { name: "workload-snapshot", pattern: "30 23 * * *", run: (tenantId) => snapshotWorkload(tenantId) },
  // Before the working day, so expiry warnings arrive with the morning reminders.
  // Hourly; sends only on the tenant's first working day from its notification hour, once per person.
  { name: "weekly-digest", pattern: "5 * * * *", run: async (tenantId) => ({ ...(await sendWeeklyDigests(tenantId)) }) },
  { name: "evidence-expiry", pattern: "50 7 * * *", run: async (tenantId) => ({ ...(await expireEvidence(tenantId)) }) },
  // ITSM: SLA clocks (at-risk warnings and breaches) every minute.
  { name: "sla-sweep", everyMs: 60_000, run: async (tenantId) => ({ ...(await sweepSla(tenantId)) }) },
  // Auto-close resolved incidents and fulfilled requests after their grace period.
  { name: "itsm-close-sweep", pattern: "10 * * * *", run: async (tenantId) => ({ incidents: await sweepIncidents(tenantId), requests: await sweepRequests(tenantId) }) },
  // Lapsed patch exceptions reopen the patch.
  { name: "patch-sweep", pattern: "40 6 * * *", run: (tenantId) => sweepPatches(tenantId) },
  // KPIs for the current month; on the tenant's package day, last month's evidence packages.
  { name: "itsm-reporting", pattern: "20 3 * * *", run: (tenantId) => runItsmReporting(tenantId) },
  // Dashboards: today's rollup rows, rebuilt every 15 minutes and once more just before midnight.
  { name: "daily-rollup", everyMs: 15 * 60_000, run: (tenantId) => rebuildRollup(tenantId) },
  { name: "daily-rollup-close", pattern: "58 23 * * *", run: (tenantId) => rebuildRollup(tenantId) },
  // The day's closing maturity level per framework, for the planned-against-actual chart.
  { name: "maturity-snapshot", pattern: "55 23 * * *", run: (tenantId) => snapshotMaturity(tenantId) },
  // Phase 6: ServiceNow and Jira imports (each connection runs on its own interval when due).
  { name: "itsm-import", everyMs: 5 * 60_000, run: (tenantId) => syncDueConnections(tenantId) },
  // Outlook events for task due dates and CAB meetings (tenants with a Microsoft 365 connection).
  { name: "calendar-sync", everyMs: 10 * 60_000, run: async (tenantId) => ({ ...((await syncCalendars(tenantId)) ?? {}) }) },
];

async function main() {
  await startTelemetry("murshid-worker");
  const library = await syncTemplateLibrary();
  if (library.created || library.updated) log.info(library, "template library synced");
  const { REDIS_URL } = config();
  // BullMQ needs its own connections (blocking commands), separate from the app's Redis client.
  const connection: ConnectionOptions = new Redis(REDIS_URL, { maxRetriesPerRequest: null });
  const heartbeat = new Redis(REDIS_URL);

  const events = new Queue<OutboxMessage>(EVENTS_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    },
  });
  const maintenance = new Queue(MAINTENANCE_QUEUE, { connection });
  await maintenance.upsertJobScheduler(
    "audit-chain-verify",
    { pattern: "15 2 * * *", tz: "Asia/Riyadh" },
    { name: "audit-chain-verify" },
  );
  for (const sweep of SWEEPS) {
    await maintenance.upsertJobScheduler(
      sweep.name,
      "everyMs" in sweep ? { every: sweep.everyMs } : { pattern: sweep.pattern, tz: "Asia/Riyadh" },
      { name: sweep.name },
    );
  }

  const eventWorker = new Worker<OutboxMessage>(
    EVENTS_QUEUE,
    async (job) => {
      const handler = handlers[job.data.type];
      if (!handler) {
        log.debug({ type: job.data.type, id: job.data.id }, "no handler for event");
        return;
      }
      await handler(job.data);
    },
    { connection, concurrency: 8 },
  );
  const maintenanceWorker = new Worker(
    MAINTENANCE_QUEUE,
    async (job) => {
      if (job.name === "audit-chain-verify") {
        const started = performance.now();
        const results = await verifyAllAuditChains();
        const broken = results.filter((r) => r.firstBrokenId);
        const ms = Math.round(performance.now() - started);
        log.info({ tenants: results.length, broken: broken.length, ms }, "audit chains verified");
        return { tenants: results.length, broken: broken.length };
      }
      const sweep = SWEEPS.find((s) => s.name === job.name);
      if (sweep) {
        const started = performance.now();
        const result = await forEachTenant(sweep.name, sweep.run);
        const ms = Math.round(performance.now() - started);
        // Quiet runs are logged only when slow, so sizing can watch the sweeps (docs/ops/SIZING.md).
        if (result.total || result.failed || ms >= 1000) log.info({ job: sweep.name, ...result, ms }, "sweep done");
        return { ...result, ms };
      }
      return null;
    },
    { connection, concurrency: 1 },
  );
  for (const w of [eventWorker, maintenanceWorker])
    w.on("failed", (job, err) => log.error({ queue: w.name, job: job?.id, err: err.message }, "job failed"));

  let stopping = false;
  const beat = async () => {
    // For the container's liveness probe (deploy/helm): the file goes stale only when this process
    // stops running its timers, whatever the state of Redis.
    if (HEARTBEAT_FILE)
      await writeFile(HEARTBEAT_FILE, String(Date.now())).catch((err: Error) => log.warn({ err: err.message }, "heartbeat file failed"));
    await heartbeat
      .set(WORKER_HEARTBEAT_KEY, String(Date.now()), "EX", 60)
      .catch((err: Error) => log.warn({ err: err.message }, "heartbeat failed"));
  };
  await beat();
  const heartbeatTimer = setInterval(beat, HEARTBEAT_INTERVAL_MS);

  const relayLoop = async () => {
    while (!stopping) {
      try {
        const result = await relayOutbox((m) => events.add(m.type, m, { jobId: m.id }).then(() => undefined));
        if (result.claimed) log.info(result, "outbox relayed");
        // Drain quickly while there is a backlog, otherwise poll.
        if (result.claimed < 50) await new Promise((r) => setTimeout(r, RELAY_INTERVAL_MS));
      } catch (error) {
        log.error({ err: error instanceof Error ? error.message : error }, "outbox relay error");
        await new Promise((r) => setTimeout(r, RELAY_INTERVAL_MS * 5));
      }
    }
  };
  const relay = relayLoop();
  log.info({ queues: [EVENTS_QUEUE, MAINTENANCE_QUEUE] }, "worker started");

  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, "worker stopping");
    clearInterval(heartbeatTimer);
    await relay;
    await Promise.allSettled([
      eventWorker.close(),
      maintenanceWorker.close(),
      events.close(),
      maintenance.close(),
    ]);
    await heartbeat.del(WORKER_HEARTBEAT_KEY).catch(() => undefined);
    await closeLive().catch(() => undefined);
    heartbeat.disconnect();
    (connection as Redis).disconnect();
    await disconnectAll();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((error: unknown) => {
  log.fatal({ err: error instanceof Error ? error.stack : error }, "worker failed to start");
  process.exit(1);
});
