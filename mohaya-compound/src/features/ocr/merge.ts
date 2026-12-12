/**
 * Live scanning reads several camera frames. Each frame may get a different field right, and a
 * misread can still pass the ID checksum, so values are voted on across frames.
 */
import type { Confidence, ParsedField, ParsedId } from "./parse";

const RANK: Record<Confidence, number> = { none: 0, low: 1, high: 2 };

/** Most frequent value among the best-confidence readings (ties: the longer, then the earlier one). */
function vote(fields: ParsedField[]): { field: ParsedField; count: number; rivals: number } {
  const top = Math.max(0, ...fields.map((f) => RANK[f.confidence]));
  const pool = fields.filter((f) => f.value && RANK[f.confidence] === top);
  if (!pool.length) return { field: { value: "", confidence: "none" }, count: 0, rivals: 0 };
  const counts = new Map<string, number>();
  for (const f of pool) counts.set(f.value, (counts.get(f.value) ?? 0) + 1);
  let best = pool[0]!;
  for (const f of pool) {
    const [c, b] = [counts.get(f.value)!, counts.get(best.value)!];
    if (c > b || (c === b && f.value.length > best.value.length)) best = f;
  }
  return { field: best, count: counts.get(best.value)!, rivals: pool.length - counts.get(best.value)! };
}

export interface LiveResult { parsed: ParsedId; idVotes: number; expiryVotes: number; idConflict: boolean }

export function combine(frames: ParsedId[]): LiveResult {
  const id = vote(frames.map((f) => f.idNumber));
  const exp = vote(frames.map((f) => f.expiry));
  // Frames disagreeing on a checksum-valid ID: never present it as certain.
  const idConflict = id.field.confidence === "high" && id.rivals > 0;
  return {
    parsed: {
      name: vote(frames.map((f) => f.name)).field,
      idNumber: idConflict ? { ...id.field, confidence: "low" } : id.field,
      expiry: exp.field,
      synthetic: frames.some((f) => f.synthetic),
    },
    idVotes: id.field.confidence === "high" ? id.count : 0,
    expiryVotes: exp.field.confidence === "high" ? exp.count : 0,
    idConflict,
  };
}

/** Done when two frames agree on a checksum-valid ID number and the expiry was found by its label. */
export const isComplete = (r: LiveResult | null) => !!r && r.idVotes >= 2 && !r.idConflict && r.expiryVotes >= 1;

/** Good enough to show after a few more frames: a checksum-valid ID number. */
export const isUsable = (r: LiveResult | null) => !!r && r.idVotes >= 1 && !r.idConflict;

/** Stop scanning after this many frames and show the best reading (with uncertain fields flagged). */
export const MAX_FRAMES = 8;

export const hasAnything = (p: ParsedId | null) => !!p && !!(p.name.value || p.idNumber.value || p.expiry.value);
