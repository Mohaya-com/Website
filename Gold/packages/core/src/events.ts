/** الأحداث الاقتصادية: الأنواع، التصفية، المواعيد. */
import { zonedParts, zonedToUtc, fmtTime } from './format';

export type EventType = 'cpi' | 'fomc' | 'minutes';
export type EventCategory = 'cpi' | 'fed';
export type EventFilter = 'all' | 'high' | 'fed' | 'cpi';

export interface EventScenario {
  name: string;
  note: string;
  dir: -1 | 0 | 1;
  strength: 1 | 2 | 3;
}

export interface MarketEvent {
  id: string;
  type: EventType;
  category: EventCategory;
  title: string;
  short: string;
  startsAt: string;
  impact: 1 | 2 | 3;
  status: 'upcoming' | 'released';
  rows: { k: string; v: string }[];
  scenarios: EventScenario[];
  note: string;
  pricedMovePct: number | null;
  unusual: boolean;
}

export function matchesFilter(e: Pick<MarketEvent, 'impact' | 'category'>, f: EventFilter): boolean {
  return f === 'all' || (f === 'high' && e.impact === 3) || e.category === f;
}

/** الحدث القادم: أول حدث لم يبدأ بعد، وإلا آخر حدث. */
export function pickHero<T extends { startsAt: string }>(events: T[], now: number): T | null {
  const sorted = [...events].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return sorted.find((e) => Date.parse(e.startsAt) > now) ?? sorted[sorted.length - 1] ?? null;
}

const parseYmd = (s: string) => s.split('-').map(Number) as [number, number, number];
const parseHm = (s: string) => s.split(':').map(Number) as [number, number];

/** موعد بتوقيت نيويورك (مع التوقيت الصيفي) إلى UTC. */
export function etToUtc(date: string, time: string): Date {
  const [y, m, d] = parseYmd(date);
  const [hh, mm] = parseHm(time);
  return zonedToUtc(y, m, d, hh, mm, 'America/New_York');
}

/** موعد نشر المحضر: بعد القرار بعدد أيام ثابت. */
export function minutesRelease(decisionDate: string, lagDays: number, timeET: string): Date {
  const [y, m, d] = parseYmd(decisionDate);
  const t = new Date(Date.UTC(y, m - 1, d + lagDays));
  const ymd = t.toISOString().slice(0, 10);
  return etToUtc(ymd, timeET);
}

export interface SessionDef {
  open: string;
  close: string;
  tz: string;
  days: number[];
}

/** نافذة الجلسة ليوم معيّن بتوقيت الرياض (تتغير جلسة أمريكا مع التوقيت الصيفي). */
export function sessionWindow(s: SessionDef, at: Date) {
  const p = zonedParts(at, s.tz);
  const [oh, om] = parseHm(s.open);
  const [ch, cm] = parseHm(s.close);
  const open = zonedToUtc(p.year, p.month, p.day, oh, om, s.tz);
  const close = zonedToUtc(p.year, p.month, p.day, ch, cm, s.tz);
  const isTradingDay = s.days.includes(p.weekday);
  const now = at.getTime();
  return {
    open,
    close,
    openText: fmtTime(open),
    closeText: fmtTime(close),
    midText: fmtTime((open.getTime() + close.getTime()) / 2),
    label: `${fmtTime(open)} – ${fmtTime(close)}`,
    isOpen: isTradingDay && now >= open.getTime() && now < close.getTime(),
    isTradingDay,
  };
}
