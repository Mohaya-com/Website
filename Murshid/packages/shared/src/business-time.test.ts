import { describe, expect, it } from "vitest";
import { addBusinessMinutes, businessMinutesBetween, isBusinessTime, type CalendarSpec } from "./business-time";

/** Sunday to Thursday, 08:00–16:00 Riyadh (UTC+3, no daylight saving). */
const riyadh: CalendarSpec = { timeZone: "Asia/Riyadh", workweek: [0, 1, 2, 3, 4], dayStart: 480, dayEnd: 960, holidays: [] };
/** Riyadh wall-clock time as an instant. */
const r = (local: string) => new Date(`${local}:00+03:00`);

// 2027-01-03 is a Sunday; 2027-01-07 Thursday; 2027-01-08/09 Friday/Saturday.
describe("businessMinutesBetween", () => {
  it("counts minutes inside one working day", () => {
    expect(businessMinutesBetween(r("2027-01-03T09:00"), r("2027-01-03T10:30"), riyadh)).toBe(90);
  });

  it("ignores time before opening and after closing", () => {
    expect(businessMinutesBetween(r("2027-01-03T06:00"), r("2027-01-03T18:00"), riyadh)).toBe(480);
  });

  it("skips the Friday–Saturday weekend", () => {
    // Thursday 15:00 → Sunday 09:00 = 60 (Thu) + 60 (Sun).
    expect(businessMinutesBetween(r("2027-01-07T15:00"), r("2027-01-10T09:00"), riyadh)).toBe(120);
  });

  it("skips holidays entered for the year", () => {
    const withHoliday = { ...riyadh, holidays: ["2027-01-04"] };
    expect(businessMinutesBetween(r("2027-01-03T15:00"), r("2027-01-05T09:00"), withHoliday)).toBe(120);
  });

  it("counts whole weeks", () => {
    expect(businessMinutesBetween(r("2027-01-03T08:00"), r("2027-01-10T08:00"), riyadh)).toBe(5 * 480);
  });

  it("is zero when the end is not after the start", () => {
    expect(businessMinutesBetween(r("2027-01-03T10:00"), r("2027-01-03T09:00"), riyadh)).toBe(0);
  });

  it("counts wall-clock minutes for a 24×7 policy", () => {
    expect(businessMinutesBetween(r("2027-01-07T22:00"), r("2027-01-08T02:00"), null)).toBe(240);
  });
});

describe("addBusinessMinutes", () => {
  it("adds within the day", () => {
    expect(addBusinessMinutes(r("2027-01-03T09:00"), 60, riyadh)).toEqual(r("2027-01-03T10:00"));
  });

  it("rolls over to the next working day", () => {
    expect(addBusinessMinutes(r("2027-01-03T15:00"), 120, riyadh)).toEqual(r("2027-01-04T09:00"));
  });

  it("rolls over the weekend and a holiday", () => {
    const cal = { ...riyadh, holidays: ["2027-01-10"] };
    // Thursday 15:30 + 60 → 30 on Thursday, Friday/Saturday off, Sunday a holiday → Monday 08:30.
    expect(addBusinessMinutes(r("2027-01-07T15:30"), 60, cal)).toEqual(r("2027-01-11T08:30"));
  });

  it("starts at opening time when created out of hours", () => {
    expect(addBusinessMinutes(r("2027-01-08T20:00"), 30, riyadh)).toEqual(r("2027-01-10T08:30"));
    expect(addBusinessMinutes(r("2027-01-03T05:00"), 0, riyadh)).toEqual(r("2027-01-03T08:00"));
  });

  it("lands exactly on closing time rather than the next morning", () => {
    expect(addBusinessMinutes(r("2027-01-03T08:00"), 480, riyadh)).toEqual(r("2027-01-03T16:00"));
  });

  it("is the inverse of businessMinutesBetween", () => {
    const start = r("2027-01-05T13:17");
    for (const minutes of [1, 59, 480, 1000, 4321]) {
      const end = addBusinessMinutes(start, minutes, riyadh);
      expect(businessMinutesBetween(start, end, riyadh)).toBe(minutes);
    }
  });

  it("handles a zone with daylight saving", () => {
    const london: CalendarSpec = { timeZone: "Europe/London", workweek: [1, 2, 3, 4, 5], dayStart: 540, dayEnd: 1020, holidays: [] };
    // Clocks go forward on Sunday 2027-03-28; Friday 16:00 GMT + 120 → Monday 10:00 BST.
    expect(addBusinessMinutes(new Date("2027-03-26T16:00:00Z"), 120, london)).toEqual(new Date("2027-03-29T09:00:00Z"));
  });

  it("refuses a calendar without working time", () => {
    expect(() => addBusinessMinutes(r("2027-01-03T09:00"), 10, { ...riyadh, workweek: [] })).toThrow(RangeError);
  });
});

describe("isBusinessTime", () => {
  it("knows working hours, weekends and holidays", () => {
    expect(isBusinessTime(r("2027-01-03T08:00"), riyadh)).toBe(true);
    expect(isBusinessTime(r("2027-01-03T16:00"), riyadh)).toBe(false);
    expect(isBusinessTime(r("2027-01-08T10:00"), riyadh)).toBe(false);
    expect(isBusinessTime(r("2027-01-03T10:00"), { ...riyadh, holidays: ["2027-01-03"] })).toBe(false);
    expect(isBusinessTime(r("2027-01-08T03:00"), null)).toBe(true);
  });
});
