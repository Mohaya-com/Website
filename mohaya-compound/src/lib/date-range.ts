import { COMPOUND_TIMEZONE } from "./datetime";

export type RangePreset = "today" | "7d" | "30d" | "month" | "custom";
export interface DateRange { from: string; to: string } // yyyy-mm-dd, Riyadh calendar days, inclusive

/** Today's date in Riyadh as yyyy-mm-dd. */
export function riyadhToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: COMPOUND_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function presetRange(p: Exclude<RangePreset, "custom">, now: Date = new Date()): DateRange {
  const to = riyadhToday(now);
  switch (p) {
    case "today": return { from: to, to };
    case "7d": return { from: addDays(to, -6), to };
    case "30d": return { from: addDays(to, -29), to };
    case "month": return { from: `${to.slice(0, 8)}01`, to };
  }
}

export function daysBetween(r: DateRange): number {
  return Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000) + 1;
}

export function isValidRange(r: DateRange): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(r.from) && /^\d{4}-\d{2}-\d{2}$/.test(r.to) && r.from <= r.to && daysBetween(r) <= 367;
}
