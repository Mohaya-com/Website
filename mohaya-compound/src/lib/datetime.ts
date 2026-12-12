/**
 * All timestamps are stored in UTC. Everything shown to people is rendered in
 * Asia/Riyadh, in the active language. Arabic uses Arabic-Indic digits only where
 * the platform's ar-SA locale does; we force Latin digits ("nu-latn") for
 * readability of times, villa numbers and codes at the gate.
 */
export const COMPOUND_TIMEZONE = "Asia/Riyadh";

export type AppLanguage = "ar" | "en";

function locale(lang: AppLanguage) {
  return lang === "ar" ? "ar-SA-u-nu-latn-ca-gregory" : "en-GB";
}

export function formatDate(value: Date | string | number, lang: AppLanguage) {
  return new Intl.DateTimeFormat(locale(lang), {
    timeZone: COMPOUND_TIMEZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(value));
}

export function formatTime(value: Date | string | number, lang: AppLanguage) {
  return new Intl.DateTimeFormat(locale(lang), {
    timeZone: COMPOUND_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(value));
}

export function formatDateTime(value: Date | string | number, lang: AppLanguage) {
  return `${formatDate(value, lang)} · ${formatTime(value, lang)}`;
}

/** Whole minutes between two instants (end defaults to now). Never negative. */
export function durationMinutes(start: Date | string | number, end: Date | string | number = Date.now()) {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Math.max(0, Math.floor(ms / 60_000));
}

export function formatDuration(minutes: number, lang: AppLanguage) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (lang === "ar") {
    if (h === 0) return `${m} د`;
    return `${h} س ${m} د`;
  }
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}
