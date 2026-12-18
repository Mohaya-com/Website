/**
 * Background worker: outbox relay, the event queue and scheduled maintenance.
 *
 *   pnpm dev:worker
 *
 * Phase 1 jobs: heartbeat (read by /api/health/ready), outbox → BullMQ relay, and the nightly
 * audit hash-chain verification for every active tenant. Notification, SLA and escalation
 * handlers attach to the same queues in later phases.
 */
import { config, createLogger } from "@murshid/core";
import { WORKER_HEARTBEAT_KEY } from "@murshid/core/health";
import { relayOutbox, verifyAllAuditChains, type OutboxMessage } from "@murshid/core/jobs";
import { startTelemetry } from "@murshid/core/telemetry";
import { disconnectAll } from "@murshid/db";
import { Queue, Worker, type ConnectionOptions } from "bullmq";
import { Redis } from "ioredis";

const log = createLogger("murshid-worker");
process.env.MURSHID_SERVICE ??= "murshid-worker";

const EVENTS_QUEUE = "murshid-events";
const MAINTENANCE_QUEUE = "murshid-maintenance";
const RELAY_INTERVAL_MS = Number(process.env.OUTBOX_RELAY_INTERVAL_MS ?? 2000);
const HEARTBEAT_INTERVAL_MS = 10_000;

/** Event handlers by type. Phase 1 has none; events are acknowledged and logged. */
const handlers: Record<string, (message: OutboxMessage) => Promise<void>> = {};

async function main() {
  await startTelemetry("murshid-worker");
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
        const results = await verifyAllAuditChains();
        const broken = results.filter((r) => r.firstBrokenId);
        log.info({ tenants: results.length, broken: broken.length }, "audit chains verified");
        return { tenants: results.length, broken: broken.length };
      }
      return null;
    },
    { connection, concurrency: 1 },
  );
  for (const w of [eventWorker, maintenanceWorker])
    w.on("failed", (job, err) => log.error({ queue: w.name, job: job?.id, err: err.message }, "job failed"));

  let stopping = false;
  const beat = () =>
    heartbeat
      .set(WORKER_HEARTBEAT_KEY, String(Date.now()), "EX", 60)
      .catch((err: Error) => log.warn({ err: err.message }, "heartbeat failed"));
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
