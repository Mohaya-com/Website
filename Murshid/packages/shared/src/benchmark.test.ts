import { describe, expect, it } from "vitest";
import { benchmarkPosition } from "./benchmark";

describe("benchmarkPosition", () => {
  const q = { p25: 1.5, median: 2.2, p75: 3 };
  it("places a level in its quartile band", () => {
    expect(benchmarkPosition(1.2, q)).toBe("below_p25");
    expect(benchmarkPosition(1.5, q)).toBe("p25_median");
    expect(benchmarkPosition(2.2, q)).toBe("median_p75");
    expect(benchmarkPosition(3, q)).toBe("median_p75");
    expect(benchmarkPosition(3.1, q)).toBe("above_p75");
  });
});
