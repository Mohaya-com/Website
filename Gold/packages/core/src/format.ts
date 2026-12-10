/** تنسيق الأرقام والأوقات. الأرقام لاتينية دائماً (كما في التصميم)، والأوقات بتوقيت الرياض. */

export const MINUS = '−';
export const RIYADH_TZ = 'Asia/Riyadh';

export const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'] as const;
export const MONTHS_AR_SHORT = ['ينا', 'فبر', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغس', 'سبتمبر', 'أكت', 'نوف', 'ديس'] as const;
export const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;

/** رقم بفواصل الآلاف وعدد ثابت من الخانات العشرية. */
export function fmtNum(n: number, digits = 0): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** رقم بإشارة: + للموجب و − (U+2212) للسالب. zero يحدد إشارة الصفر. */
export function signed(n: number, digits = 1, suffix = '', zero: '' | '+' = ''): string {
  const sign = n > 0 ? '+' : n < 0 ? MINUS : zero;
  return sign + fmtNum(Math.abs(n), digits) + suffix;
}

export function pct(n: number, digits = 1, zero: '' | '+' = ''): string {
  return signed(n, digits, '%', zero);
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = الأحد
}

const partsCache = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = partsCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
      hourCycle: 'h23',
    });
    partsCache.set(tz, f);
  }
  return f;
}

const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** مكوّنات التاريخ في منطقة زمنية معيّنة. */
export function zonedParts(date: Date | number | string, tz: string = RIYADH_TZ): ZonedParts {
  const d = date instanceof Date ? date : new Date(date);
  const out: Record<string, string> = {};
  for (const p of formatter(tz).formatToParts(d)) out[p.type] = p.value;
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour: Number(out.hour) % 24,
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WD[out.weekday ?? 'Sun'] ?? 0,
  };
}

/** يحوّل وقتاً محلياً في منطقة زمنية (مثل 08:30 نيويورك) إلى لحظة UTC، مع مراعاة التوقيت الصيفي. */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(t, tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = asUtc - guess;
    if (diff === 0) break;
    t -= diff;
  }
  return new Date(t);
}

const p2 = (n: number) => (n < 10 ? '0' : '') + n;

/** "16:30" بتوقيت الرياض. */
export function fmtTime(date: Date | number | string, tz: string = RIYADH_TZ): string {
  const p = zonedParts(date, tz);
  return `${p2(p.hour)}:${p2(p.minute)}`;
}

/** "13:30 UTC" للموعد الأصلي. */
export function fmtUtcTime(date: Date | number | string): string {
  return `${fmtTime(date, 'UTC')} UTC`;
}

/** "10 ديسمبر". */
export function fmtDayMonth(date: Date | number | string, tz: string = RIYADH_TZ): string {
  const p = zonedParts(date, tz);
  return `${p.day} ${MONTHS_AR[p.month - 1]}`;
}

export function fmtWeekday(date: Date | number | string, tz: string = RIYADH_TZ): string {
  return WEEKDAYS_AR[zonedParts(date, tz).weekday]!;
}

/** "الخميس 10 ديسمبر · 00:00 الرياض" كما في ترويسة الشاشة الرئيسية. */
export function fmtHeaderDate(date: Date | number | string): string {
  return `${fmtWeekday(date)} ${fmtDayMonth(date)} · ${fmtTime(date)} الرياض`;
}

/** "الخميس · 16:30" كما في بطاقات الأحداث. */
export function fmtWeekdayTime(date: Date | number | string): string {
  return `${fmtWeekday(date)} · ${fmtTime(date)}`;
}

export function monthName(monthIndex0: number): string {
  return MONTHS_AR[((monthIndex0 % 12) + 12) % 12]!;
}

export interface Countdown {
  d: number;
  h: number;
  m: number;
  s: number;
}

export function countdown(ms: number): Countdown {
  let diff = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(diff / 86400);
  diff -= d * 86400;
  const h = Math.floor(diff / 3600);
  diff -= h * 3600;
  const m = Math.floor(diff / 60);
  const s = diff - m * 60;
  return { d, h, m, s };
}

export const pad2 = p2;

/** "بعد 16 س 29 د" للودجت. */
export function fmtRelativeShort(ms: number): string {
  const c = countdown(ms);
  if (c.d > 0) return `بعد ${c.d} ي ${c.h} س`;
  return `بعد ${c.h} س ${c.m} د`;
}

/** عدّاد بالساعات الكلية: "16:29:41" أو "16:29" (يتجاوز 24 ساعة عند الحاجة). */
export function fmtCountdownClock(ms: number, seconds = true): string {
  const c = countdown(ms);
  const hh = p2(c.d * 24 + c.h);
  return seconds ? `${hh}:${p2(c.m)}:${p2(c.s)}` : `${hh}:${p2(c.m)}`;
}

/** تسمية محور زمني لنطاق معيّن (بتوقيت الرياض). */
export function axisLabel(date: Date | number | string, kind: 'time' | 'dayMonth' | 'monthYear', yearOfNow?: number): string {
  const p = zonedParts(date);
  if (kind === 'time') return `${p2(p.hour)}:${p2(p.minute)}`;
  if (kind === 'dayMonth') return `${p.day} ${MONTHS_AR_SHORT[p.month - 1]}`;
  const showYear = p.month === 12 || p.month === 1 || (yearOfNow !== undefined && p.year !== yearOfNow);
  return showYear ? `${MONTHS_AR_SHORT[p.month - 1]} ${String(p.year).slice(2)}` : MONTHS_AR[p.month - 1]!;
}
