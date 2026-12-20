import { db, type Tx } from "@murshid/db";
import {
  BENCHMARK_MIN_PEERS,
  BENCHMARK_SEGMENTS,
  benchmarkPosition,
  type BenchmarkPosition,
  type BenchmarkSegment,
  type LocalizedText,
} from "@murshid/shared";
import { z } from "zod";
import { isPlatformAdmin, requirePermission, withContext, type RequestContext } from "../context";
import { ForbiddenError, NotFoundError } from "../errors";

/**
 * Peer benchmarking (PLAN 6.1, ADR 0026). Banks that opt in compare their latest maturity levels
 * with the quartiles of the other participating banks. The comparison is computed in the database
 * by app.benchmark_cohort, which returns aggregates only, only where at least five other banks
 * have a level, and nothing to a bank that does not take part itself (give to get).
 */

export interface BenchmarkFramework {
  id: string;
  code: string;
  version: string;
  name: LocalizedText;
}

export interface BenchmarkRow {
  scope: "framework" | "domain";
  id: string;
  code: string;
  title: LocalizedText;
  /** This bank's latest level (from its maturity snapshots); null without one. */
  level: number | null;
  /** Null while fewer than BENCHMARK_MIN_PEERS other banks have a level here. */
  cohort: { peers: number; p25: number; median: number; p75: number } | null;
  position: BenchmarkPosition | null;
}

export interface BenchmarkParticipationView {
  participating: boolean;
  segment: BenchmarkSegment;
  optedInAt: Date | null;
}

export interface BenchmarkView {
  participation: BenchmarkParticipationView;
  frameworks: BenchmarkFramework[];
  framework: BenchmarkFramework | null;
  /** The cohort compared against: every participant, or those in this bank's size band. */
  cohort: BenchmarkSegment;
  /** Other participating banks with a framework level in the last 180 days. */
  peerCount: number;
  minPeers: number;
  /** When this bank's latest framework level was taken. */
  levelAt: Date | null;
  rows: BenchmarkRow[];
}

interface CohortRow {
  scope: string;
  scope_id: string;
  peers: number;
  p25: unknown;
  median: unknown;
  p75: unknown;
}

const num = (v: unknown) => Number(v);

/** Frameworks banks share (global packs with a maturity model), newest version of each code. */
async function sharedFrameworks(tx: Pick<Tx, "framework">): Promise<BenchmarkFramework[]> {
  const rows = await tx.framework.findMany({
    where: { tenantId: null, status: "published", isStub: false, supersededBy: { none: {} } },
    select: { id: true, code: true, version: true, name: true },
    orderBy: { code: "asc" },
  });
  return rows.map((r) => ({ id: r.id, code: r.code, version: r.version, name: r.name as LocalizedText }));
}

function cohortMap(rows: CohortRow[]) {
  return new Map(
    rows.map((r) => [`${r.scope}:${r.scope_id}`, { peers: r.peers, p25: num(r.p25), median: num(r.median), p75: num(r.p75) }]),
  );
}

async function frameworkOutline(tx: Pick<Tx, "frameworkDomain">, framework: BenchmarkFramework) {
  const domains = await tx.frameworkDomain.findMany({
    where: { frameworkId: framework.id },
    select: { id: true, code: true, title: true },
    orderBy: { sortOrder: "asc" },
  });
  return [
    { scope: "framework" as const, id: framework.id, code: framework.code, title: framework.name },
    ...domains.map((d) => ({ scope: "domain" as const, id: d.id, code: d.code, title: d.title as LocalizedText })),
  ];
}

export const BenchmarkQuerySchema = z.object({
  frameworkId: z.uuid().optional(),
  cohort: z.enum(["all", "segment"]).default("all"),
});

export async function getBenchmark(ctx: RequestContext, raw: z.input<typeof BenchmarkQuerySchema> = {}): Promise<BenchmarkView> {
  requirePermission(ctx, "benchmark:read");
  const query = BenchmarkQuerySchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const part = await tx.benchmarkParticipation.findUnique({ where: { tenantId: ctx.tenantId } });
    const participation: BenchmarkParticipationView = {
      participating: !!part,
      segment: (part?.segment as BenchmarkSegment | undefined) ?? "all",
      optedInAt: part?.optedInAt ?? null,
    };
    const frameworks = await sharedFrameworks(tx);
    const framework = (query.frameworkId ? frameworks.find((f) => f.id === query.frameworkId) : frameworks[0]) ?? null;
    if (query.frameworkId && !framework) throw new NotFoundError("Framework");
    const cohort: BenchmarkSegment = query.cohort === "segment" && participation.segment !== "all" ? participation.segment : "all";
    const empty = { participation, frameworks, framework, cohort, peerCount: 0, minPeers: BENCHMARK_MIN_PEERS, levelAt: null, rows: [] };
    if (!framework) return empty;

    const [outline, own, cohortRows, [count]] = await Promise.all([
      frameworkOutline(tx, framework),
      tx.maturitySnapshot.findMany({
        where: { frameworkId: framework.id, scope: { in: ["framework", "domain"] }, source: { not: "simulation" } },
        distinct: ["scope", "scopeId"],
        orderBy: [{ scope: "asc" }, { scopeId: "asc" }, { takenAt: "desc" }],
        select: { scope: true, scopeId: true, level: true, takenAt: true },
      }),
      // Empty unless this bank takes part (enforced in the function, not here).
      tx.$queryRaw<CohortRow[]>`SELECT * FROM app.benchmark_cohort(${framework.id}::uuid, ${cohort})`,
      tx.$queryRaw<Array<{ n: number }>>`SELECT app.benchmark_peer_count(${framework.id}::uuid, ${cohort}) AS n`,
    ]);
    const levels = new Map(own.map((s) => [`${s.scope}:${s.scopeId}`, s]));
    const quartiles = cohortMap(cohortRows);
    const rows: BenchmarkRow[] = outline.map((o) => {
      const level = levels.get(`${o.scope}:${o.id}`)?.level ?? null;
      const q = quartiles.get(`${o.scope}:${o.id}`) ?? null;
      return { ...o, level, cohort: q, position: q && level != null ? benchmarkPosition(level, q) : null };
    });
    return {
      ...empty,
      peerCount: Number(count?.n ?? 0),
      levelAt: levels.get(`framework:${framework.id}`)?.takenAt ?? null,
      rows,
    };
  });
}

export const ParticipationSchema = z.object({
  participate: z.boolean(),
  segment: z.enum(BENCHMARK_SEGMENTS).default("all"),
});

/** Opts this bank in or out, or changes its size band. The audit trigger records each change. */
export async function setBenchmarkParticipation(ctx: RequestContext, raw: z.input<typeof ParticipationSchema>): Promise<BenchmarkParticipationView> {
  requirePermission(ctx, "benchmark:manage");
  const input = ParticipationSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    if (!input.participate) {
      await tx.benchmarkParticipation.deleteMany({ where: { tenantId: ctx.tenantId } });
      return { participating: false, segment: "all", optedInAt: null };
    }
    const row = await tx.benchmarkParticipation.upsert({
      where: { tenantId: ctx.tenantId },
      create: { tenantId: ctx.tenantId, segment: input.segment, optedInById: ctx.membershipId },
      update: { segment: input.segment },
    });
    return { participating: true, segment: row.segment as BenchmarkSegment, optedInAt: row.optedInAt };
  });
}

export interface PlatformBenchmarkView {
  frameworks: BenchmarkFramework[];
  framework: BenchmarkFramework | null;
  participants: number;
  minPeers: number;
  rows: Array<Omit<BenchmarkRow, "level" | "position">>;
}

/**
 * The platform operator's view: the same aggregates over every participating bank, under the same
 * minimum, and no bank's own level. Runs as murshid_platform without a tenant.
 */
export async function platformBenchmark(userId: string, frameworkId?: string): Promise<PlatformBenchmarkView> {
  if (!(await isPlatformAdmin(userId))) throw new ForbiddenError("benchmark:read");
  const p = db("platform");
  const frameworks = await sharedFrameworks(p);
  const framework = (frameworkId ? frameworks.find((f) => f.id === frameworkId) : frameworks[0]) ?? null;
  if (!framework) return { frameworks, framework: null, participants: 0, minPeers: BENCHMARK_MIN_PEERS, rows: [] };
  const [outline, cohortRows, [count]] = await Promise.all([
    frameworkOutline(p, framework),
    p.$queryRaw<CohortRow[]>`SELECT * FROM app.benchmark_cohort(${framework.id}::uuid, 'all')`,
    p.$queryRaw<Array<{ n: number }>>`SELECT app.benchmark_peer_count(${framework.id}::uuid, 'all') AS n`,
  ]);
  const quartiles = cohortMap(cohortRows);
  return {
    frameworks,
    framework,
    participants: Number(count?.n ?? 0),
    minPeers: BENCHMARK_MIN_PEERS,
    rows: outline.map((o) => ({ ...o, cohort: quartiles.get(`${o.scope}:${o.id}`) ?? null })),
  };
}
