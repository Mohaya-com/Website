import { describe, expect, it } from "vitest";
import { BridgeRuleInputSchema, matchesFilter, parseControlRef } from "./bridge";

describe("bridge filters", () => {
  it("matches every record with an empty filter", () => {
    expect(matchesFilter({}, { type: "normal" })).toBe(true);
  });

  it("requires every field to match one of its values", () => {
    const filter = { type: ["normal", "emergency"], riskLevel: ["high", "critical"] };
    expect(matchesFilter(filter, { type: "normal", riskLevel: "high" })).toBe(true);
    expect(matchesFilter(filter, { type: "standard", riskLevel: "high" })).toBe(false);
    expect(matchesFilter(filter, { type: "normal" })).toBe(false);
  });

  it("compares numbers and booleans by value", () => {
    expect(matchesFilter({ priority: [1, 2] }, { priority: 2 })).toBe(true);
    expect(matchesFilter({ major: [true] }, { major: true })).toBe(true);
    expect(matchesFilter({ major: [true] }, { major: false })).toBe(false);
  });
});

describe("control references", () => {
  it("parses framework and control codes", () => {
    expect(parseControlRef("SAMA-ITGF:3.4.1")).toEqual({ framework: "SAMA-ITGF", control: "3.4.1" });
    expect(parseControlRef("3.4.1")).toBeNull();
    expect(parseControlRef("sama:3.4.1")).toBeNull();
  });

  it("validates rule input", () => {
    const ok = BridgeRuleInputSchema.safeParse({
      name: { ar: "التغييرات", en: "Changes" },
      recordType: "change",
      controlRefs: ["SAMA-ITGF:3.4.1"],
    });
    expect(ok.success).toBe(true);
    expect(BridgeRuleInputSchema.safeParse({ name: { ar: "x", en: "x" }, recordType: "change", controlRefs: [] }).success).toBe(false);
  });
});
