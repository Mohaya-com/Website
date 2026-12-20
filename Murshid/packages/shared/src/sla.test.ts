import { describe, expect, it } from "vitest";
import type { CalendarSpec } from "./business-time";
import {
  elapsedMinutes,
  evaluateTimer,
  pauseTimer,
  percentile,
  remainingMinutes,
  reopenTimer,
  resumeTimer,
  riskReason,
  startTimer,
  stopTimer,
} from "./sla";

const cal: CalendarSpec = { timeZone: "Asia/Riyadh", workweek: [0, 1, 2, 3, 4], dayStart: 480, dayEnd: 960, holidays: [] };
const r = (local: string) => new Date(`${local}:00+03:00`);
const policy = { threshold: 0.75, minSamples: 5 };

describe("SLA timers", () => {
  it("projects the breach in business time", () => {
    // P2 resolution: 8 business hours from Thursday 14:00 → Sunday 14:00.
    const t = startTimer(480, r("2027-01-07T14:00"), cal);
    expect(t.breachAt).toEqual(r("2027-01-10T14:00"));
  });

  it("does not count paused time, and moves the breach out", () => {
    let t = startTimer(240, r("2027-01-03T08:00"), cal);
    t = pauseTimer(t, r("2027-01-03T09:00"));
    expect(t.breachAt).toBeNull();
    expect(elapsedMinutes(t, r("2027-01-03T15:00"), cal)).toBe(60);
    t = resumeTimer(t, r("2027-01-03T11:00"), cal);
    expect(t.pausedMinutes).toBe(120);
    expect(t.breachAt).toEqual(r("2027-01-03T14:00"));
    expect(remainingMinutes(t, r("2027-01-03T12:00"), cal)).toBe(120);
  });

  it("counts a pause only in business minutes", () => {
    let t = startTimer(480, r("2027-01-07T15:00"), cal);
    t = pauseTimer(t, r("2027-01-07T15:30"));
    t = resumeTimer(t, r("2027-01-10T09:00"), cal); // 30 Thu + 60 Sun
    expect(t.pausedMinutes).toBe(90);
    expect(elapsedMinutes(t, r("2027-01-10T09:00"), cal)).toBe(30);
  });

  it("stops within target", () => {
    const t = stopTimer(startTimer(60, r("2027-01-03T08:00"), cal), r("2027-01-03T08:45"), cal);
    expect(t.elapsedMinutes).toBe(45);
    expect(t.breached).toBe(false);
    expect(t.breachedAt).toBeNull();
  });

  it("stops past target as breached, at the projected breach time", () => {
    const t = stopTimer(startTimer(60, r("2027-01-03T08:00"), cal), r("2027-01-03T10:00"), cal);
    expect(t.breached).toBe(true);
    expect(t.breachedAt).toEqual(r("2027-01-03T09:00"));
  });

  it("closes an open pause when stopped", () => {
    let t = startTimer(60, r("2027-01-03T08:00"), cal);
    t = pauseTimer(t, r("2027-01-03T08:30"));
    t = stopTimer(t, r("2027-01-03T12:00"), cal);
    expect(t.elapsedMinutes).toBe(30);
    expect(t.breached).toBe(false);
  });

  it("reopens without counting the time it was stopped", () => {
    let t = startTimer(120, r("2027-01-03T08:00"), cal);
    t = stopTimer(t, r("2027-01-03T09:00"), cal);
    t = reopenTimer(t, r("2027-01-04T09:00"), cal);
    expect(t.stoppedAt).toBeNull();
    expect(elapsedMinutes(t, r("2027-01-04T09:30"), cal)).toBe(90);
    expect(t.breachAt).toEqual(r("2027-01-04T10:00"));
  });

  it("ignores pause and resume on a stopped timer", () => {
    const stopped = stopTimer(startTimer(60, r("2027-01-03T08:00"), cal), r("2027-01-03T08:10"), cal);
    expect(pauseTimer(stopped, r("2027-01-03T09:00"))).toBe(stopped);
    expect(resumeTimer(stopped, r("2027-01-03T09:00"), cal)).toBe(stopped);
  });
});

describe("breach prediction", () => {
  it("flags at the threshold", () => {
    expect(riskReason(44, 60, policy)).toBeNull();
    expect(riskReason(45, 60, policy)).toBe("threshold");
  });

  it("flags from history when similar open records usually run past the target", () => {
    // After 20 minutes, the similar records still open took 50–200 minutes; p80 = 150 > 120.
    const history = { durations: [10, 15, 50, 90, 120, 150, 200, 200] };
    expect(riskReason(20, 120, policy, history)).toBe("history");
    expect(riskReason(20, 240, policy, history)).toBeNull();
  });

  it("does not trust thin history", () => {
    expect(riskReason(20, 120, policy, { durations: [500, 600] })).toBeNull();
  });

  it("computes nearest-rank percentiles", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.8)).toBe(4);
    expect(percentile([7], 0.8)).toBe(7);
    expect(Number.isNaN(percentile([], 0.5))).toBe(true);
  });
});

describe("evaluateTimer", () => {
  it("marks at-risk once, then breach once", () => {
    let t = startTimer(60, r("2027-01-03T08:00"), cal);
    let res = evaluateTimer(t, r("2027-01-03T08:50"), cal, policy);
    expect(res.becameAtRisk).toBe("threshold");
    t = res.timer;
    res = evaluateTimer(t, r("2027-01-03T08:55"), cal, policy);
    expect(res.becameAtRisk).toBeNull();
    res = evaluateTimer(res.timer, r("2027-01-03T09:01"), cal, policy);
    expect(res.becameBreached).toBe(true);
    expect(res.timer.breachedAt).toEqual(r("2027-01-03T09:00"));
    expect(res.timer.atRisk).toBe(false);
    res = evaluateTimer(res.timer, r("2027-01-03T10:00"), cal, policy);
    expect(res.becameBreached).toBe(false);
  });

  it("does not flag a paused timer as at risk, but a paused timer cannot breach either", () => {
    let t = startTimer(60, r("2027-01-03T08:00"), cal);
    t = pauseTimer(t, r("2027-01-03T08:10"));
    const res = evaluateTimer(t, r("2027-01-03T15:00"), cal, policy);
    expect(res.becameAtRisk).toBeNull();
    expect(res.becameBreached).toBe(false);
  });

  it("leaves stopped timers alone", () => {
    const t = stopTimer(startTimer(60, r("2027-01-03T08:00"), cal), r("2027-01-03T08:20"), cal);
    expect(evaluateTimer(t, r("2027-01-05T08:00"), cal, policy).timer).toBe(t);
  });
});
