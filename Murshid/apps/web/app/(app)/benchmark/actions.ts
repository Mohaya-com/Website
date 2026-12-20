"use server";
import { setBenchmarkParticipation } from "@murshid/core/benchmarking";
import type { BenchmarkSegment } from "@murshid/shared";
import { runAction, type ActionResult } from "@/lib/action";

export async function setParticipationAction(input: { participate: boolean; segment: BenchmarkSegment }): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await setBenchmarkParticipation(ctx, input);
    return null;
  }, ["/benchmark"]);
}
