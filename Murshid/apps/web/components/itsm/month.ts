import { localDate } from "@murshid/shared";

/** "YYYY-MM" for the month containing `now` in the time zone. */
export function currentMonth(now: Date, timeZone: string): string {
  return localDate(now, timeZone).slice(0, 7);
}

/** Moves a "YYYY-MM" month by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The month parameter if valid, else the current month. */
export function monthParam(value: string | undefined, now: Date, timeZone: string): string {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : currentMonth(now, timeZone);
}
