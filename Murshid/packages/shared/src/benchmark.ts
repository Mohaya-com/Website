/**
 * Peer benchmarking (PLAN 6.1, ADR 0026). A bank that takes part may say which size band it is
 * in, so it can compare itself with banks of its size as well as with everyone. "all" means it
 * did not say. The band is self-declared and never shown to anyone else.
 */
export const BENCHMARK_SEGMENTS = ["all", "large", "medium", "small"] as const;
export type BenchmarkSegment = (typeof BENCHMARK_SEGMENTS)[number];

/** No aggregate is shown until at least this many OTHER banks have a level for it. */
export const BENCHMARK_MIN_PEERS = 5;

/** Where a bank's level sits against its peers' quartiles. */
export type BenchmarkPosition = "below_p25" | "p25_median" | "median_p75" | "above_p75";

export function benchmarkPosition(level: number, q: { p25: number; median: number; p75: number }): BenchmarkPosition {
  if (level < q.p25) return "below_p25";
  if (level < q.median) return "p25_median";
  if (level <= q.p75) return "median_p75";
  return "above_p75";
}
