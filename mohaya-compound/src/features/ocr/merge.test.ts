import { describe, expect, it } from "vitest";
import { combine, isComplete } from "./merge";
import type { ParsedId } from "./parse";

type C = "high" | "low" | "none";
const f = (value: string, confidence: C) => ({ value, confidence });
const p = (n: [string, C], i: [string, C], e: [string, C]): ParsedId => ({ name: f(...n), idNumber: f(...i), expiry: f(...e), synthetic: true });

describe("live scan voting", () => {
  it("keeps the best value per field across frames", () => {
    const r = combine([
      p(["SALEM", "low"], ["1963852741", "low"], ["", "none"]),
      p(["SALEM IKHTIBAR WAHMI", "high"], ["1963852742", "high"], ["2029-09-14", "high"]),
      p(["", "none"], ["1963852742", "high"], ["2029-09-15", "low"]),
    ]);
    expect(r.parsed.name.value).toBe("SALEM IKHTIBAR WAHMI");
    expect(r.parsed.idNumber).toEqual(f("1963852742", "high"));
    expect(r.parsed.expiry).toEqual(f("2029-09-14", "high"));
    expect(isComplete(r)).toBe(true);
  });

  it("a single checksum-valid misread is not enough: two frames must agree", () => {
    const one = combine([p(["X Y", "high"], ["1962852743", "high"], ["2029-09-14", "high"])]);
    expect(isComplete(one)).toBe(false);
    const r = combine([
      p(["X Y", "high"], ["1962852743", "high"], ["2029-09-14", "high"]),
      p(["X Y", "high"], ["1963852742", "high"], ["", "none"]),
      p(["X Y", "high"], ["1963852742", "high"], ["", "none"]),
    ]);
    expect(r.parsed.idNumber.value).toBe("1963852742");
    expect(r.idVotes).toBe(2);
    // One frame read a different valid number: flag the ID for checking instead of finishing.
    expect(r.idConflict).toBe(true);
    expect(r.parsed.idNumber.confidence).toBe("low");
    expect(isComplete(r)).toBe(false);
    // Name + agreed ID close the scan; the expiry is not needed.
    const agreed = combine([p(["X Y", "high"], ["1963852742", "high"], ["", "none"]), p(["X Y", "high"], ["1963852742", "high"], ["", "none"])]);
    expect(isComplete(agreed)).toBe(true);
  });

  it("stays open without a full name or a checksum-valid ID", () => {
    const id = ["1963852742", "high"] as [string, C];
    expect(isComplete(combine([p(["SALEM", "low"], id, ["", "none"]), p(["SALEM", "low"], id, ["", "none"])]))).toBe(false);
    expect(isComplete(combine([p(["X Y Z", "high"], ["1963852741", "low"], ["2029-09-14", "high"])]))).toBe(false);
  });
});
