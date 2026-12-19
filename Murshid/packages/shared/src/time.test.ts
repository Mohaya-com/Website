import { describe, expect, it } from "vitest";
import { addDays, daysBetween, localDate, localParts, weekStart, zonedInstant } from "./time";

describe("tenant-local time", () => {
  it("maps Riyadh wall-clock times to instants (UTC+3, no daylight saving)", () => {
    expect(zonedInstant("2027-03-14", 8 * 60, "Asia/Riyadh").toISOString()).toBe("2027-03-14T05:00:00.000Z");
    expect(localDate(new Date("2027-03-13T22:30:00Z"), "Asia/Riyadh")).toBe("2027-03-14");
    expect(localParts(new Date("2027-03-14T05:00:00Z"), "Asia/Riyadh")).toMatchObject({ hour: 8, weekday: 0 });
  });

  it("handles a zone with daylight saving", () => {
    // London is on BST (UTC+1) on 1 July.
    expect(zonedInstant("2027-07-01", 9 * 60, "Europe/London").toISOString()).toBe("2027-07-01T08:00:00.000Z");
    expect(zonedInstant("2027-01-15", 9 * 60, "Europe/London").toISOString()).toBe("2027-01-15T09:00:00.000Z");
  });

  it("does calendar arithmetic across month ends and starts weeks on Sunday", () => {
    expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
    expect(daysBetween("2027-03-01", "2027-02-27")).toBe(-2);
    expect(weekStart("2027-03-18")).toBe("2027-03-14");
    expect(weekStart("2027-03-14")).toBe("2027-03-14");
  });
});
