/** محللات ردود المصادر المجانية: دوال نقية تُختبر على عينات مسجلة من الردود الحقيقية. */
import type { Bar, DatedValue, FedTargetPoint } from '@meyar/core';

export class SourceError extends Error {}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const n = Number(v.replace(/[$,\s]/g, ''));
  return v.trim() !== '' && Number.isFinite(n) ? n : null;
};

/** ماسح TradingView: {data:[{s:'TVC:GOLD', d:[...]}]} → قيم الأعمدة لكل رمز. */
export function parseTvScan(json: unknown, columns: string[]): Map<string, Record<string, number | null>> {
  const data = (json as { data?: { s: string; d: unknown[] }[] })?.data;
  if (!Array.isArray(data)) throw new SourceError('TradingView: رد غير متوقع');
  const out = new Map<string, Record<string, number | null>>();
  for (const row of data) {
    if (!row || typeof row.s !== 'string' || !Array.isArray(row.d)) continue;
    const rec: Record<string, number | null> = {};
    columns.forEach((c, i) => (rec[c] = num(row.d[i])));
    out.set(row.s, rec);
  }
  return out;
}

/** تاريخ Nasdaq: الصفوف بتاريخ MM/DD/YYYY وأرقام نصية → شموع تصاعدية. */
export function parseNasdaqHistory(json: unknown): Bar[] {
  const rows = (json as { data?: { tradesTable?: { rows?: Record<string, string>[] } } | null })?.data?.tradesTable?.rows;
  if (!Array.isArray(rows)) throw new SourceError('Nasdaq: لا توجد بيانات تاريخية');
  const out: Bar[] = [];
  for (const r of rows) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r.date ?? '');
    const close = num(r.close);
    if (!m || close === null) continue;
    const high = num(r.high) ?? close;
    const low = num(r.low) ?? close;
    const open = num(r.open);
    out.push({ date: `${m[3]}-${m[1]}-${m[2]}`, ...(open !== null ? { open } : {}), high, low, close });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** CSV من FRED: observation_date,SERIES مع "." للقيم المفقودة. */
export function parseFredCsv(text: string): DatedValue[] {
  const lines = text.trim().split(/\r?\n/);
  if (!lines.length || !/date/i.test(lines[0]!)) throw new SourceError('FRED: رد غير متوقع');
  const out: DatedValue[] = [];
  for (const line of lines.slice(1)) {
    const [date, v] = line.split(',');
    const value = num(v);
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && value !== null) out.push({ date, value });
  }
  return out;
}

/** نطاق الفائدة اليومي (الحد الأدنى والأعلى) → نقاط التغير فقط، مع أول نقطة كبداية. */
export function fedTargetPoints(lower: DatedValue[], upper: DatedValue[]): FedTargetPoint[] {
  const lo = new Map(lower.map((p) => [p.date, p.value]));
  const out: FedTargetPoint[] = [];
  for (const u of upper) {
    const l = lo.get(u.date);
    if (l === undefined) continue;
    const prev = out[out.length - 1];
    if (!prev || prev.lower !== l || prev.upper !== u.value) out.push({ date: u.date, lower: l, upper: u.value });
  }
  return out;
}

/** متوسط توقعات الفيدرالي للفائدة (سنوي): نختار نهاية العام القادم إن وُجد، وإلا آخر سنة متاحة. */
export function fedProjectionFrom(points: DatedValue[], now: number): { year: number; median: number } | null {
  if (!points.length) return null;
  const next = new Date(now).getUTCFullYear() + 1;
  const p = points.find((x) => Number(x.date.slice(0, 4)) === next) ?? points[points.length - 1]!;
  return { year: Number(p.date.slice(0, 4)), median: p.value };
}

/** تقرير CFTC (القديم، العقود الآجلة فقط): صافي مراكز غير التجاريين = الشراء − البيع. */
export function parseCftc(json: unknown): DatedValue[] {
  if (!Array.isArray(json)) throw new SourceError('CFTC: رد غير متوقع');
  const out: DatedValue[] = [];
  for (const r of json as Record<string, string>[]) {
    const date = (r.report_date_as_yyyy_mm_dd ?? '').slice(0, 10);
    const long = num(r.noncomm_positions_long_all);
    const short = num(r.noncomm_positions_short_all);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && long !== null && short !== null) out.push({ date, value: long - short });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const p2 = (n: number) => String(n).padStart(2, '0');

/**
 * تقويم الفيدرالي من federalreserve.gov: لوحة لكل سنة، وفي كل صف شهر ("January" أو "Apr/May") وأيام ("27-28" أو "30-1"، والنجمة = توقعات اقتصادية).
 * يُتجاهل ما ليس اجتماعاً مجدولاً من يومين.
 */
export function parseFomcCalendar(html: string): { start: string; decision: string }[] {
  const out: { start: string; decision: string }[] = [];
  const heads = [...html.matchAll(/(\d{4}) FOMC Meetings/g)];
  heads.forEach((h, i) => {
    const year = Number(h[1]);
    const panel = html.slice(h.index, heads[i + 1]?.index ?? html.length);
    const months = [...panel.matchAll(/fomc-meeting__month[^>]*>\s*<strong>\s*([^<]+?)\s*<\/strong>/g)].map((m) => m[1]!);
    const dates = [...panel.matchAll(/fomc-meeting__date[^>]*>\s*([^<]+?)\s*</g)].map((m) => m[1]!);
    months.forEach((mon, j) => {
      const d = /^(\d{1,2})-(\d{1,2})\*?$/.exec(dates[j] ?? '');
      if (!d) return;
      const [m1, m2] = mon.split('/').map((x) => MONTHS.indexOf(x.trim().slice(0, 3).toLowerCase()));
      if (m1 === undefined || m1 < 0) return;
      const sm = m1;
      const em = m2 !== undefined && m2 >= 0 ? m2 : m1;
      const sy = year;
      const ey = em < sm ? year + 1 : year;
      out.push({ start: `${sy}-${p2(sm + 1)}-${p2(Number(d[1]))}`, decision: `${ey}-${p2(em + 1)}-${p2(Number(d[2]))}` });
    });
  });
  if (!out.length) throw new SourceError('federalreserve.gov: لم يُعثر على مواعيد الاجتماعات');
  return out.sort((a, b) => (a.decision < b.decision ? -1 : 1));
}

/** جدول BLS لمواعيد التضخم: "November 2026" | "Dec. 10, 2026" → تاريخ الصدور والشهر المرجعي. */
export function parseBlsCpiSchedule(html: string): { date: string; refMonth: string }[] {
  const out: { date: string; refMonth: string }[] = [];
  for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row[1]!.matchAll(/<td[^>]*>\s*([^<]*?)\s*<\/td>/g)].map((m) => m[1]!);
    const ref = /^([A-Za-z]+)\s+(\d{4})$/.exec(cells[0] ?? '');
    const rel = /^([A-Za-z]+)\.?\s+(\d{1,2}),\s+(\d{4})$/.exec(cells[1] ?? '');
    if (!ref || !rel) continue;
    const rm = MONTHS.indexOf(ref[1]!.slice(0, 3).toLowerCase());
    const dm = MONTHS.indexOf(rel[1]!.slice(0, 3).toLowerCase());
    if (rm < 0 || dm < 0) continue;
    out.push({ date: `${rel[3]}-${p2(dm + 1)}-${p2(Number(rel[2]))}`, refMonth: `${ref[2]}-${p2(rm + 1)}` });
  }
  if (!out.length) throw new SourceError('BLS: لم يُعثر على مواعيد التضخم');
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export interface ChartPoint {
  t: number;
  close: number;
}

/** رسم Yahoo Finance: الطوابع الزمنية والإغلاقات مع تخطي الفراغات. */
export function parseYahooChart(json: unknown): { points: ChartPoint[]; last: number | null; gmtoffset: number } {
  const r = (json as { chart?: { result?: { meta?: Record<string, unknown>; timestamp?: number[]; indicators?: { quote?: { close?: (number | null)[] }[] } }[] } })?.chart?.result?.[0];
  if (!r || !Array.isArray(r.timestamp)) throw new SourceError('Yahoo Finance: رد غير متوقع');
  const closes = r.indicators?.quote?.[0]?.close ?? [];
  const points: ChartPoint[] = [];
  r.timestamp.forEach((ts, i) => {
    const c = closes[i];
    if (typeof c === 'number' && Number.isFinite(c)) points.push({ t: ts * 1000, close: c });
  });
  return { points, last: num(r.meta?.regularMarketPrice), gmtoffset: num(r.meta?.gmtoffset) ?? 0 };
}

/** إغلاقات يومية بتاريخ السوق المحلي (gmtoffset بالثواني). */
export function dailyCloses(points: ChartPoint[], gmtoffset: number): DatedValue[] {
  const byDate = new Map<string, number>();
  for (const p of points) byDate.set(new Date(p.t + gmtoffset * 1000).toISOString().slice(0, 10), p.close);
  return [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** يحوّل شموع صندوق (GLD/SLV) إلى سعر الأونصة بقسمتها على نسبة الصندوق إلى السعر الفوري. */
export function fundToOunce(bars: Bar[], ratio: number, digits = 2): Bar[] {
  const f = 10 ** digits;
  const r = (v: number) => Math.round((v / ratio) * f) / f;
  return bars.map((b) => ({ date: b.date, ...(b.open !== undefined ? { open: r(b.open) } : {}), high: r(b.high), low: r(b.low), close: r(b.close) }));
}

export const fill = (tpl: string, vars: Record<string, string | number>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? encodeURIComponent(String(vars[k])) : `{${k}}`));
