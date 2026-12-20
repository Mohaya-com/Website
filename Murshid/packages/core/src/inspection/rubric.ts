/**
 * Mock inspection scoring rubric (PLAN 5.5): pure and deterministic. The AI writes the requests
 * and the narrative; the scores, the readiness verdict and the gaps come only from this rubric, so
 * the same answers always get the same result and an inspector's mood never moves a score.
 *
 * Item scores, 0–3:
 *   Evidence request
 *     3  approved evidence for the criterion that is valid for more than 30 days
 *     2  approved evidence that expires within 30 days, or evidence still in review
 *     1  a written answer only, no evidence
 *     0  nothing
 *   Question
 *     3  a substantive answer (120+ characters) backed by attached evidence
 *     2  a substantive answer without evidence
 *     1  a thin answer (20–119 characters)
 *     0  no answer (under 20 characters)
 *
 * Readiness = 70% answers (mean item score / 3) + 30% maturity (mean of level / target, capped at
 * 1, unassessed = 0). Ready at 80% or more, partially ready at 50% or more, otherwise not ready.
 *
 * Gaps: every item scoring 0 (high severity) or 1 (medium), and every item scoring 2 because its
 * evidence is expiring or still in review (low).
 */

export const SUBSTANTIVE_ANSWER = 120;
export const MIN_ANSWER = 20;
export const EXPIRY_WARNING_DAYS = 30;
export const WEIGHT_ANSWERS = 0.7;
export const WEIGHT_MATURITY = 0.3;

export type ItemKind = "evidence_request" | "question";

export interface EvidenceFact {
  status: "draft" | "submitted" | "approved" | "rejected" | "expired";
  validUntil: Date | null;
}

export interface RubricItem {
  kind: ItemKind;
  response: string | null;
  /** Evidence the respondent attached to this item. */
  attached: EvidenceFact[];
  /** For an evidence request: evidence already on file for the control and criterion. */
  onFile: EvidenceFact[];
}

export type ScoreReason =
  | "evidence_valid"
  | "evidence_expiring"
  | "evidence_in_review"
  | "answer_only"
  | "nothing"
  | "answer_with_evidence"
  | "answer_without_evidence"
  | "thin_answer"
  | "no_answer";

export interface ItemScore {
  score: 0 | 1 | 2 | 3;
  reason: ScoreReason;
}

const DAY = 86_400_000;

function valid(e: EvidenceFact, asOf: Date): boolean {
  return e.status === "approved" && (e.validUntil == null || e.validUntil.getTime() >= asOf.getTime());
}

function answerLength(text: string | null): number {
  return (text ?? "").replace(/\s+/g, " ").trim().length;
}

export function scoreItem(item: RubricItem, asOf: Date): ItemScore {
  const evidence = [...item.attached, ...item.onFile];
  if (item.kind === "evidence_request") {
    const current = evidence.filter((e) => valid(e, asOf));
    const lasting = current.some((e) => e.validUntil == null || e.validUntil.getTime() - asOf.getTime() > EXPIRY_WARNING_DAYS * DAY);
    if (lasting) return { score: 3, reason: "evidence_valid" };
    if (current.length) return { score: 2, reason: "evidence_expiring" };
    if (evidence.some((e) => e.status === "submitted")) return { score: 2, reason: "evidence_in_review" };
    if (answerLength(item.response) >= MIN_ANSWER) return { score: 1, reason: "answer_only" };
    return { score: 0, reason: "nothing" };
  }
  const length = answerLength(item.response);
  if (length < MIN_ANSWER) return { score: 0, reason: "no_answer" };
  if (length < SUBSTANTIVE_ANSWER) return { score: 1, reason: "thin_answer" };
  const backed = item.attached.some((e) => e.status === "approved" || e.status === "submitted");
  return backed ? { score: 3, reason: "answer_with_evidence" } : { score: 2, reason: "answer_without_evidence" };
}

export type Rating = "ready" | "partially_ready" | "not_ready";

export function ratingFor(readiness: number): Rating {
  if (readiness >= 0.8) return "ready";
  if (readiness >= 0.5) return "partially_ready";
  return "not_ready";
}

export interface ControlInput {
  controlId: string;
  level: number | null;
  target: number;
  items: Array<RubricItem & { id: string }>;
}

export type Severity = "high" | "medium" | "low";

export interface GapDraft {
  itemId: string;
  controlId: string;
  severity: Severity;
  reason: ScoreReason;
}

export interface InspectionResult {
  readiness: number;
  rating: Rating;
  answers: number;
  maturity: number;
  items: Array<{ id: string; controlId: string } & ItemScore>;
  gaps: GapDraft[];
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Level as a share of target, capped at 1; an unassessed control counts 0, a zero target 1. */
export function maturityFactor(level: number | null, target: number): number {
  if (target <= 0) return 1;
  if (level == null) return 0;
  return Math.min(1, level / target);
}

export function scoreRubric(controls: readonly ControlInput[], asOf: Date): InspectionResult {
  const items = controls.flatMap((c) => c.items.map((i) => ({ id: i.id, controlId: c.controlId, ...scoreItem(i, asOf) })));
  const answers = items.length ? items.reduce((s, i) => s + i.score, 0) / (items.length * 3) : 0;
  const maturity = controls.length ? controls.reduce((s, c) => s + maturityFactor(c.level, c.target), 0) / controls.length : 0;
  const readiness = round3(WEIGHT_ANSWERS * answers + WEIGHT_MATURITY * maturity);
  const gaps: GapDraft[] = [];
  for (const i of items) {
    if (i.score === 0) gaps.push({ itemId: i.id, controlId: i.controlId, severity: "high", reason: i.reason });
    else if (i.score === 1) gaps.push({ itemId: i.id, controlId: i.controlId, severity: "medium", reason: i.reason });
    else if (i.reason === "evidence_expiring" || i.reason === "evidence_in_review")
      gaps.push({ itemId: i.id, controlId: i.controlId, severity: "low", reason: i.reason });
  }
  const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  gaps.sort((a, b) => order[a.severity] - order[b.severity]);
  return { readiness, rating: ratingFor(readiness), answers: round3(answers), maturity: round3(maturity), items, gaps };
}

/** How many controls an inspection samples, most at risk first. */
export const SAMPLE_SIZE = 5;

/** Picks the sample: largest gap to target first, then unassessed, then by code. */
export function sampleControls<T extends { code: string; level: number | null; target: number }>(controls: readonly T[], size = SAMPLE_SIZE): T[] {
  return [...controls]
    .sort((a, b) => {
      const gapA = a.target - (a.level ?? -1);
      const gapB = b.target - (b.level ?? -1);
      if (gapA !== gapB) return gapB - gapA;
      return a.code.localeCompare(b.code, "en", { numeric: true });
    })
    .slice(0, size);
}
