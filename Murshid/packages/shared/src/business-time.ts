import { addDays, localDate, zonedInstant } from "./time";

/**
 * Business-time arithmetic for SLA clocks (docs/ARCHITECTURE.md §11). A calendar is a working
 * week, working hours and holidays in one time zone; `null` means round the clock (24×7). Pure,
 * and uses only Intl, so the server and the browser compute the same numbers.
 */
export interface CalendarSpec {
  timeZone: string;
  /** Working weekdays, 0 = Sunday. */
  workweek: readonly number[];
  /** Minutes after local midnight. */
  dayStart: number;
  dayEnd: number;
  /** Local dates (YYYY-MM-DD) that are not worked. */
  holidays: readonly string[];
}

const MINUTE = 60_000;
/** Ten years of days: a guard against calendars with no working time at all. */
const MAX_DAYS = 3660;

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function isWorkingDay(date: string, cal: CalendarSpec, holidays: ReadonlySet<string>): boolean {
  return cal.workweek.includes(weekday(date)) && !holidays.has(date);
}

/** The working window of a local date, as instants. */
function windowOf(date: string, cal: CalendarSpec): [number, number] {
  return [zonedInstant(date, cal.dayStart, cal.timeZone).getTime(), zonedInstant(date, cal.dayEnd, cal.timeZone).getTime()];
}

/** Whether the calendar has any working time at all. */
export function hasWorkingTime(cal: CalendarSpec): boolean {
  return cal.workweek.length > 0 && cal.dayEnd > cal.dayStart;
}

/** Business minutes between two instants (0 when `to` is not after `from`). */
export function businessMinutesBetween(from: Date, to: Date, cal: CalendarSpec | null): number {
  const start = from.getTime();
  const end = to.getTime();
  if (end <= start) return 0;
  if (!cal) return Math.floor((end - start) / MINUTE);
  const holidays = new Set(cal.holidays);
  // Start one day early: in zones west of UTC a window can begin on the previous local date.
  let date = addDays(localDate(from, cal.timeZone), -1);
  const last = localDate(to, cal.timeZone);
  let total = 0;
  for (let i = 0; i < MAX_DAYS + 2 && date <= last; i++, date = addDays(date, 1)) {
    if (!isWorkingDay(date, cal, holidays)) continue;
    const [ws, we] = windowOf(date, cal);
    const overlap = Math.min(we, end) - Math.max(ws, start);
    if (overlap > 0) total += overlap;
  }
  return Math.floor(total / MINUTE);
}

/**
 * The instant at which `minutes` business minutes have passed after `from`. With zero minutes it
 * is `from` itself when that is working time, else the start of the next working window.
 */
export function addBusinessMinutes(from: Date, minutes: number, cal: CalendarSpec | null): Date {
  if (minutes < 0) throw new RangeError("minutes must not be negative");
  if (!cal) return new Date(from.getTime() + minutes * MINUTE);
  if (!hasWorkingTime(cal)) throw new RangeError("The calendar has no working time");
  const holidays = new Set(cal.holidays);
  const start = from.getTime();
  let remaining = minutes * MINUTE;
  let date = addDays(localDate(from, cal.timeZone), -1);
  for (let i = 0; i < MAX_DAYS; i++, date = addDays(date, 1)) {
    if (!isWorkingDay(date, cal, holidays)) continue;
    const [ws, we] = windowOf(date, cal);
    if (we <= start) continue;
    const begin = Math.max(ws, start);
    const available = we - begin;
    if (remaining <= available) return new Date(begin + remaining);
    remaining -= available;
  }
  throw new RangeError("The calendar has no working time in the next ten years");
}

/** Whether an instant falls in working time. */
export function isBusinessTime(at: Date, cal: CalendarSpec | null): boolean {
  if (!cal) return true;
  const date = localDate(at, cal.timeZone);
  if (!isWorkingDay(date, cal, new Set(cal.holidays))) return false;
  const [ws, we] = windowOf(date, cal);
  const t = at.getTime();
  return t >= ws && t < we;
}

/** Business minutes in one full working day of the calendar (1440 for 24×7). */
export function minutesPerDay(cal: CalendarSpec | null): number {
  return cal ? cal.dayEnd - cal.dayStart : 1440;
}
