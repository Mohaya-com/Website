import { db, disconnectAll } from "@murshid/db";
import { createTenant, createUser, uid } from "@murshid/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError } from "../errors";
import { testActor, type TestActor } from "../testing";
import { getBenchmark, platformBenchmark, setBenchmarkParticipation } from "./index";

/**
 * Peer benchmarking (PLAN 6.1): aggregates only, at least five OTHER participating banks, nothing
 * for a bank that does not take part, stale and simulated levels left out.
 */

const o = () => db("owner");
const DAY = 86_400_000;
let frameworkId: string;
let d1: string;
let d2: string;
let me: TestActor;
let reader: TestActor;
const peers: string[] = [];

async function snapshot(tenantId: string, scope: "framework" | "domain", scopeId: string, level: number, ageDays = 1, source: "nightly" | "simulation" = "nightly") {
  await o().maturitySnapshot.create({
    data: { id: uid(), tenantId, frameworkId, scope, scopeId, level, source, takenAt: new Date(Date.now() - ageDays * DAY) },
  });
}

beforeAll(async () => {
  // A shared (global) framework: banks compare levels on the same domains.
  frameworkId = uid();
  d1 = uid();
  d2 = uid();
  await o().framework.create({
    data: { id: frameworkId, code: "BENCH-TEST", version: "1", name: { ar: "إطار اختبار", en: "Benchmark test" }, issuer: { ar: "", en: "Test" }, packHash: "x" },
  });
  await o().frameworkDomain.createMany({
    data: [
      { id: d1, frameworkId, code: "1", title: { ar: "", en: "Domain one" }, sortOrder: 1 },
      { id: d2, frameworkId, code: "2", title: { ar: "", en: "Domain two" }, sortOrder: 2 },
    ],
  });

  me = await testActor({ roles: ["tenant_admin"], name: "bench-admin" });
  reader = await testActor({ tenantId: me.ctx.tenantId, roles: ["cro_cco"], name: "bench-reader" });
  await snapshot(me.ctx.tenantId, "framework", frameworkId, 3.5);
  await snapshot(me.ctx.tenantId, "domain", d1, 1.2);
  // A simulated level is newer but never counts as the bank's own level.
  await snapshot(me.ctx.tenantId, "framework", frameworkId, 5, 0, "simulation");

  // Five peers with levels 1..5; only four of them have a level for domain two.
  for (let i = 1; i <= 5; i++) {
    const t = await createTenant(`peer${i}`);
    peers.push(t.id);
    await o().benchmarkParticipation.create({ data: { tenantId: t.id, segment: i <= 3 ? "large" : "small" } });
    await snapshot(t.id, "framework", frameworkId, 2, 30); // older level, superseded below
    await snapshot(t.id, "framework", frameworkId, i);
    await snapshot(t.id, "domain", d1, i / 2);
    if (i <= 4) await snapshot(t.id, "domain", d2, i);
  }
  // A participant whose last level is older than 180 days, and one that only simulated.
  const stale = await createTenant("stale");
  await o().benchmarkParticipation.create({ data: { tenantId: stale.id } });
  await snapshot(stale.id, "framework", frameworkId, 0.5, 200);
  await snapshot(stale.id, "domain", d2, 0.5, 200);
  const simulated = await createTenant("sim");
  await o().benchmarkParticipation.create({ data: { tenantId: simulated.id } });
  await snapshot(simulated.id, "framework", frameworkId, 0.5, 1, "simulation");
  // A bank with a level that does not take part.
  const outsider = await createTenant("outsider");
  await snapshot(outsider.id, "framework", frameworkId, 0.1);
});

afterAll(async () => {
  await disconnectAll();
});

describe("benchmarking", () => {
  it("shows nothing but the bank's own levels and the peer count until it takes part", async () => {
    const view = await getBenchmark(me.ctx, { frameworkId });
    expect(view.participation.participating).toBe(false);
    expect(view.peerCount).toBe(5);
    expect(view.rows.map((r) => [r.scope, r.code, r.level, r.cohort])).toEqual([
      ["framework", "BENCH-TEST", 3.5, null],
      ["domain", "1", 1.2, null],
      ["domain", "2", null, null],
    ]);
    // The database function itself returns nothing to a non-participant.
    const direct = await o().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${me.ctx.tenantId}, true)`;
      return tx.$queryRaw<unknown[]>`SELECT * FROM app.benchmark_cohort(${frameworkId}::uuid, 'all')`;
    });
    expect(direct).toEqual([]);
  });

  it("only an administrator can opt in", async () => {
    await expect(setBenchmarkParticipation(reader.ctx, { participate: true })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("compares with the quartiles of at least five other banks, rounded, without its own level", async () => {
    await setBenchmarkParticipation(me.ctx, { participate: true, segment: "large" });
    const view = await getBenchmark(reader.ctx, { frameworkId });
    expect(view.participation).toMatchObject({ participating: true, segment: "large" });
    const [fw, one, two] = view.rows;
    // Peers 1..5 (latest levels): the bank's 3.5, the stale 0.5 and the outsider are left out.
    expect(fw).toMatchObject({ level: 3.5, cohort: { peers: 5, p25: 2, median: 3, p75: 4 }, position: "median_p75" });
    expect(one).toMatchObject({ level: 1.2, cohort: { peers: 5, p25: 1, median: 1.5, p75: 2 }, position: "p25_median" });
    // Only four other banks have a level for domain two: nothing is shown.
    expect(two).toMatchObject({ level: null, cohort: null, position: null });
  });

  it("compares within the bank's size band only when five other banks are in it", async () => {
    const view = await getBenchmark(me.ctx, { frameworkId, cohort: "segment" });
    expect(view.cohort).toBe("large");
    expect(view.peerCount).toBe(3);
    expect(view.rows.every((r) => r.cohort === null)).toBe(true);
  });

  it("keeps the comparison to aggregates for the platform operator", async () => {
    const plain = await createUser("not-platform");
    await expect(platformBenchmark(plain.id, frameworkId)).rejects.toBeInstanceOf(ForbiddenError);
    const admin = await createUser("platform-admin");
    await o().platformAdmin.create({ data: { userId: admin.id } });
    const view = await platformBenchmark(admin.id, frameworkId);
    // Every participant counts here, the test bank included (six with a recent level): levels
    // 1, 2, 3, 3.5, 4 and 5 (its simulated 5 is not a level), so the median 3.25 shows as 3.3.
    expect(view.participants).toBe(6);
    expect(view.rows[0]).toMatchObject({ scope: "framework", cohort: { peers: 6, median: 3.3 } });
    expect(view.rows[0]).not.toHaveProperty("level");
  });

  it("opting out removes the bank from everyone's cohort and records who did it", async () => {
    await setBenchmarkParticipation(me.ctx, { participate: false });
    const view = await getBenchmark(me.ctx, { frameworkId });
    expect(view.participation.participating).toBe(false);
    expect(view.rows.every((r) => r.cohort === null)).toBe(true);
    const log = await o().auditLog.findMany({
      where: { tenantId: me.ctx.tenantId, entityType: "benchmark_participation" },
      orderBy: { id: "asc" },
      select: { action: true, actorId: true },
    });
    expect(log.map((l) => l.action)).toEqual(["benchmark_participation.insert", "benchmark_participation.delete"]);
    expect(log.every((l) => l.actorId === me.userId)).toBe(true);
  });
});
