import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";
import { addDays, daysBetween, isValidRange, presetRange, riyadhToday } from "./date-range";

describe("csv", () => {
  it("quotes, escapes and neutralises formulas", () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+966")).toBe("'+966");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(null)).toBe("");
    expect(csvCell(12)).toBe("12");
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
  });

  it("builds a BOM-prefixed CRLF file with labelled columns", () => {
    const csv = toCsv([{ villa: "12", name: "زائر تجريبي", minutes: 15 }], [
      { key: "villa", label: "Villa" }, { key: "name", label: "الاسم" }, { key: "minutes", label: "Minutes", format: (v) => `${v} min` },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1)).toBe("Villa,الاسم,Minutes\r\n12,زائر تجريبي,15 min\r\n");
  });
});

describe("date ranges (Riyadh days)", () => {
  it("uses the Riyadh calendar day", () => {
    // 22:30 UTC on 10 Dec is 01:30 on 11 Dec in Riyadh
    expect(riyadhToday(new Date("2026-12-10T22:30:00Z"))).toBe("2026-12-11");
  });
  it("computes presets", () => {
    const now = new Date("2026-12-11T09:00:00Z");
    expect(presetRange("today", now)).toEqual({ from: "2026-12-11", to: "2026-12-11" });
    expect(presetRange("7d", now)).toEqual({ from: "2026-12-05", to: "2026-12-11" });
    expect(presetRange("30d", now)).toEqual({ from: "2026-11-12", to: "2026-12-11" });
    expect(presetRange("month", now)).toEqual({ from: "2026-12-01", to: "2026-12-11" });
  });
  it("validates ranges", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween({ from: "2026-12-01", to: "2026-12-11" })).toBe(11);
    expect(isValidRange({ from: "2026-12-11", to: "2026-12-01" })).toBe(false);
    expect(isValidRange({ from: "2024-01-01", to: "2026-01-01" })).toBe(false);
    expect(isValidRange({ from: "2026-01-01", to: "2026-12-31" })).toBe(true);
  });
});
