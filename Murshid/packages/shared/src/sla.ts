import { addBusinessMinutes, businessMinutesBetween, type CalendarSpec } from "./business-time";

/**
 * SLA timer engine (docs/ARCHITECTURE.md §11). A timer counts business minutes from its start,
 * minus the business minutes it spent paused. Every function here is pure: the service loads a
 * timer, applies one of these, and writes the result back.
 */
export interface TimerState {
  targetMinutes: number;
  startedAt: Date;
  /** Business minutes of pauses already closed. */
  pausedMinutes: number;
  pausedAt: Date | null;
  stoppedAt: Date | null;
  breachAt: Date | null;
  elapsedMinutes: number | null;
  breached: boolean;
  breachedAt: Date | null;
  atRisk: boolean;
  atRiskAt: Date | null;
}

export function startTimer(targetMinutes: number, at: Date, cal: CalendarSpec | null): TimerState {
  return {
    targetMinutes,
    startedAt: at,
    pausedMinutes: 0,
    pausedAt: null,
    stoppedAt: null,
    breachAt: addBusinessMinutes(at, targetMinutes, cal),
    elapsedMinutes: null,
    breached: false,
    breachedAt: null,
    atRisk: false,
    atRiskAt: null,
  };
}

/** Business minutes counted so far (up to `now`, the pause, or the stop). */
export function elapsedMinutes(timer: TimerState, now: Date, cal: CalendarSpec | null): number {
  if (timer.stoppedAt && timer.elapsedMinutes !== null) return timer.elapsedMinutes;
  const until = timer.stoppedAt ?? timer.pausedAt ?? now;
  return Math.max(0, businessMinutesBetween(timer.startedAt, until, cal) - timer.pausedMinutes);
}

/** Business minutes left before the target (negative once breached). */
export function remainingMinutes(timer: TimerState, now: Date, cal: CalendarSpec | null): number {
  return timer.targetMinutes - elapsedMinutes(timer, now, cal);
}

/** When the timer will breach if it keeps running (pauses already taken into account). */
function projectedBreach(timer: TimerState, cal: CalendarSpec | null): Date {
  return addBusinessMinutes(timer.startedAt, timer.targetMinutes + timer.pausedMinutes, cal);
}

export function pauseTimer(timer: TimerState, at: Date): TimerState {
  if (timer.stoppedAt || timer.pausedAt) return timer;
  return { ...timer, pausedAt: at, breachAt: null };
}

export function resumeTimer(timer: TimerState, at: Date, cal: CalendarSpec | null): TimerState {
  if (timer.stoppedAt || !timer.pausedAt) return timer;
  const paused = businessMinutesBetween(timer.pausedAt, at, cal);
  const next = { ...timer, pausedAt: null, pausedMinutes: timer.pausedMinutes + paused };
  return { ...next, breachAt: next.breached ? timer.breachAt : projectedBreach(next, cal) };
}

/** Stops the clock (responded, resolved). A paused timer closes its pause first. */
export function stopTimer(timer: TimerState, at: Date, cal: CalendarSpec | null): TimerState {
  if (timer.stoppedAt) return timer;
  const resumed = timer.pausedAt ? resumeTimer(timer, at, cal) : timer;
  const elapsed = Math.max(0, businessMinutesBetween(resumed.startedAt, at, cal) - resumed.pausedMinutes);
  const breached = resumed.breached || elapsed > resumed.targetMinutes;
  return {
    ...resumed,
    stoppedAt: at,
    elapsedMinutes: elapsed,
    breached,
    breachedAt: resumed.breachedAt ?? (breached ? (resumed.breachAt ?? at) : null),
    atRisk: false,
  };
}

/** Reopens a stopped clock (a resolved incident reopened): the time stopped does not count. */
export function reopenTimer(timer: TimerState, at: Date, cal: CalendarSpec | null): TimerState {
  if (!timer.stoppedAt) return timer;
  const gap = businessMinutesBetween(timer.stoppedAt, at, cal);
  const next: TimerState = { ...timer, stoppedAt: null, elapsedMinutes: null, pausedMinutes: timer.pausedMinutes + gap };
  return { ...next, breachAt: next.breached ? timer.breachAt : projectedBreach(next, cal) };
}

/** Business minutes similar records took, for breach prediction. */
export interface RiskHistory {
  durations: readonly number[];
}

export interface RiskPolicy {
  /** Share of the target after which a running timer is at risk (0.75 by default). */
  threshold: number;
  /** Fewest similar records still open at this point before history is trusted. */
  minSamples: number;
}

export type RiskReason = "threshold" | "history";

/**
 * Why a running timer is at risk, or null. Two explainable rules:
 * - **threshold:** it has used at least `threshold` of its target.
 * - **history:** of similar records that were still open after this much time, 80% were done
 *   within some duration p80; the timer is at risk when p80 is past the target, i.e. the time
 *   such records still needed is longer than the time this one has left.
 */
export function riskReason(elapsed: number, target: number, policy: RiskPolicy, history?: RiskHistory): RiskReason | null {
  if (elapsed >= target * policy.threshold) return "threshold";
  if (!history) return null;
  const stillOpen = history.durations.filter((d) => d > elapsed);
  if (stillOpen.length < policy.minSamples) return null;
  const p80 = percentile(stillOpen, 0.8);
  // p80 − elapsed (time still needed) > target − elapsed (time left)  ⇔  p80 > target.
  return p80 > target ? "history" : null;
}

/** The p-th percentile (0–1) of a list, by the nearest-rank method. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1]!;
}

export interface SweepResult {
  timer: TimerState;
  /** What changed this sweep, for notifications and activity. */
  becameAtRisk: RiskReason | null;
  becameBreached: boolean;
}

/** Re-evaluates a running timer at `now`: marks at-risk and breach once each. */
export function evaluateTimer(
  timer: TimerState,
  now: Date,
  cal: CalendarSpec | null,
  policy: RiskPolicy,
  history?: RiskHistory,
): SweepResult {
  if (timer.stoppedAt) return { timer, becameAtRisk: null, becameBreached: false };
  const elapsed = elapsedMinutes(timer, now, cal);
  let next = timer;
  let becameBreached = false;
  let becameAtRisk: RiskReason | null = null;
  if (!timer.breached && elapsed > timer.targetMinutes) {
    next = { ...next, breached: true, breachedAt: timer.breachAt ?? now, atRisk: false };
    becameBreached = true;
  }
  if (!next.breached && !next.pausedAt && !next.atRisk) {
    const reason = riskReason(elapsed, timer.targetMinutes, policy, history);
    if (reason) {
      next = { ...next, atRisk: true, atRiskAt: now };
      becameAtRisk = reason;
    }
  }
  return { timer: next, becameAtRisk, becameBreached };
}

/** The share of a timer's target used, for progress bars (may pass 1). */
export function usedShare(timer: TimerState, now: Date, cal: CalendarSpec | null): number {
  return timer.targetMinutes > 0 ? elapsedMinutes(timer, now, cal) / timer.targetMinutes : 0;
}
