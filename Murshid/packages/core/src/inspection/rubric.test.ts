import { describe, expect, it } from "vitest";
import { maturityFactor, ratingFor, sampleControls, scoreItem, scoreRubric, type RubricItem } from "./rubric";

const asOf = new Date("2026-12-20T00:00:00Z");
const days = (n: number) => new Date(asOf.getTime() + n * 86_400_000);
const long = "نراجع سجل الحوادث أسبوعياً ويعرض مدير العمليات تقريراً شهرياً على اللجنة، وتُحفظ المحاضر في نظام الوثائق مع قائمة الإجراءات المتخذة لكل ملاحظة.";
const item = (over: Partial<RubricItem>): RubricItem => ({ kind: "evidence_request", response: null, attached: [], onFile: [], ...over });

describe("rubric: evidence requests", () => {
  it("gives 3 for approved evidence valid beyond 30 days, on file or attached", () => {
    expect(scoreItem(item({ onFile: [{ status: "approved", validUntil: null }] }), asOf)).toEqual({ score: 3, reason: "evidence_valid" });
    expect(scoreItem(item({ attached: [{ status: "approved", validUntil: days(90) }] }), asOf).score).toBe(3);
  });

  it("gives 2 when the evidence expires within 30 days or is still in review", () => {
    expect(scoreItem(item({ onFile: [{ status: "approved", validUntil: days(10) }] }), asOf)).toEqual({ score: 2, reason: "evidence_expiring" });
    expect(scoreItem(item({ attached: [{ status: "submitted", validUntil: null }] }), asOf)).toEqual({ score: 2, reason: "evidence_in_review" });
  });

  it("ignores expired, rejected and draft evidence", () => {
    const bad = item({ onFile: [{ status: "approved", validUntil: days(-1) }, { status: "rejected", validUntil: null }, { status: "draft", validUntil: null }] });
    expect(scoreItem(bad, asOf)).toEqual({ score: 0, reason: "nothing" });
    expect(scoreItem({ ...bad, response: "We keep it in the shared drive somewhere." }, asOf)).toEqual({ score: 1, reason: "answer_only" });
  });
});

describe("rubric: questions", () => {
  const q = (response: string | null, attached: RubricItem["attached"] = []) => scoreItem(item({ kind: "question", response, attached }), asOf);
  it("scores by substance and support", () => {
    expect(q(null)).toEqual({ score: 0, reason: "no_answer" });
    expect(q("   نعم   ")).toEqual({ score: 0, reason: "no_answer" });
    expect(q("We review incidents every week.")).toEqual({ score: 1, reason: "thin_answer" });
    expect(q(long)).toEqual({ score: 2, reason: "answer_without_evidence" });
    expect(q(long, [{ status: "approved", validUntil: null }])).toEqual({ score: 3, reason: "answer_with_evidence" });
    expect(q(long, [{ status: "rejected", validUntil: null }]).score).toBe(2);
  });

  it("does not count evidence already on file for a question", () => {
    expect(scoreItem(item({ kind: "question", response: null, onFile: [{ status: "approved", validUntil: null }] }), asOf).score).toBe(0);
  });
});

describe("rubric: readiness and gaps", () => {
  it("weights answers 70% and maturity 30%", () => {
    const result = scoreRubric(
      [
        {
          controlId: "a",
          level: 3,
          target: 3,
          items: [
            { id: "1", ...item({ onFile: [{ status: "approved", validUntil: null }] }) },
            { id: "2", ...item({ kind: "question", response: long }) },
          ],
        },
        { controlId: "b", level: null, target: 3, items: [{ id: "3", ...item({}) }, { id: "4", ...item({ kind: "question", response: "short but twenty chars" }) }] },
      ],
      asOf,
    );
    // answers: (3 + 2 + 0 + 1) / 12 = 0.5; maturity: (1 + 0) / 2 = 0.5
    expect(result.answers).toBe(0.5);
    expect(result.maturity).toBe(0.5);
    expect(result.readiness).toBe(0.5);
    expect(result.rating).toBe("partially_ready");
    expect(result.gaps.map((g) => [g.itemId, g.severity])).toEqual([
      ["3", "high"],
      ["4", "medium"],
    ]);
  });

  it("records low-severity gaps for expiring or unreviewed evidence and none for full marks", () => {
    const result = scoreRubric(
      [
        {
          controlId: "a",
          level: 3,
          target: 3,
          items: [
            { id: "1", ...item({ onFile: [{ status: "approved", validUntil: days(5) }] }) },
            { id: "2", ...item({ onFile: [{ status: "approved", validUntil: null }] }) },
            { id: "3", ...item({ kind: "question", response: long }) },
          ],
        },
      ],
      asOf,
    );
    expect(result.gaps).toEqual([{ itemId: "1", controlId: "a", severity: "low", reason: "evidence_expiring" }]);
  });

  it("is deterministic and maps thresholds to ratings", () => {
    const controls = [{ controlId: "a", level: 2, target: 3, items: [{ id: "1", ...item({ kind: "question", response: long }) }] }];
    expect(scoreRubric(controls, asOf)).toEqual(scoreRubric(controls, asOf));
    expect([ratingFor(0.8), ratingFor(0.79), ratingFor(0.5), ratingFor(0.49)]).toEqual(["ready", "partially_ready", "partially_ready", "not_ready"]);
    expect([maturityFactor(null, 3), maturityFactor(4, 3), maturityFactor(1, 0)]).toEqual([0, 1, 1]);
  });

  it("samples the controls furthest below target first", () => {
    const sample = sampleControls(
      [
        { code: "3.3.10", level: 2, target: 3 },
        { code: "3.3.2", level: 3, target: 3 },
        { code: "3.3.8", level: 1, target: 3 },
        { code: "3.3.9", level: null, target: 3 },
        { code: "3.3.1", level: 2, target: 3 },
      ],
      3,
    );
    expect(sample.map((c) => c.code)).toEqual(["3.3.9", "3.3.8", "3.3.1"]);
  });
});
