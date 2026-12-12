import { describe, expect, it } from "vitest";
import { maskIdentity, normalizeSaudiMobile, toLatinDigits } from "@/lib/digits";
import { durationMinutes, formatTime } from "@/lib/datetime";
import { DEFAULT_THRESHOLDS, timerState } from "@/lib/visit-timer";

describe("digits", () => {
  it("converts Arabic-Indic and Persian digits", () => {
    expect(toLatinDigits("فيلا ٢٧")).toBe("فيلا 27");
    expect(toLatinDigits("۱۲۳")).toBe("123");
  });
  it("normalises Saudi mobiles", () => {
    expect(normalizeSaudiMobile("0501234567")).toBe("+966501234567");
    expect(normalizeSaudiMobile("+966 50 123 4567")).toBe("+966501234567");
    expect(normalizeSaudiMobile("٠٥٠١٢٣٤٥٦٧")).toBe("+966501234567");
    expect(normalizeSaudiMobile("0401234567")).toBeNull();
  });
  it("masks identity numbers", () => {
    expect(maskIdentity("1012345678")).toBe("••••••5678");
    expect(maskIdentity("12")).toBe("••••");
  });
});

describe("datetime", () => {
  it("renders in Asia/Riyadh (UTC+3)", () => {
    // 09:30 UTC is 12:30 PM in Riyadh
    expect(formatTime("2026-01-01T09:30:00Z", "en")).toMatch(/12:30\s?pm/i);
  });
  it("computes non-negative whole minutes", () => {
    expect(durationMinutes("2026-01-01T09:00:00Z", "2026-01-01T09:16:59Z")).toBe(16);
    expect(durationMinutes("2026-01-01T09:00:00Z", "2026-01-01T08:00:00Z")).toBe(0);
  });
});

describe("visit timer", () => {
  const d = DEFAULT_THRESHOLDS.delivery;
  it("follows delivery thresholds 15/25", () => {
    expect(timerState(14, d)).toBe("normal");
    expect(timerState(15, d)).toBe("approaching");
    expect(timerState(25, d)).toBe("overdue");
  });
});
