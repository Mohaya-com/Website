/**
 * يبني لقطة سوق حتمية من أرقام التصميم (fixtures/sample.json) لوضع العينة التوضيحية.
 * القيم الوسيطة تُستكمل بالاستيفاء مع ضوضاء "جسر براوني" ثابتة البذرة كي تمر السلسلة بنقاط التصميم تماماً.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sessionWindow, type Bar, type DatedValue, type Metal, type SectorProfile } from '@meyar/core';
import type { AppConfig } from '../config';
import { emptySnapshot, type MarketSnapshot, type StockQuote, type Tick } from './types';

type Knot = [number, number];
const DAY = 86400000;
const MIN = 60000;

interface MetalFixture {
  hourly: { end: string; values: number[] };
  detail: { start: string; stepMinutes: number; values: number[] };
  recent: { start: string; end: string; values: number[] };
  week: { start: string; values: number[] };
  knots: [string, number][];
  noisePct: number;
  rangePct: number;
}

export interface FixtureFile {
  now: string;
  seed: number;
  metals: Record<Metal, MetalFixture>;
  macro: {
    fedTarget: { date: string; lower: number; upper: number }[];
    fedProjection: { year: number; median: number } | null;
    series: Record<'dollar' | 'realYield' | 'us10y' | 'brent' | 'gvz', { knots: [string, number][]; noisePct: number }>;
    cpi: { core: [string, number][]; headline: [string, number][] };
  };
  cot: { start: string; knots: [string, number][]; noisePct: number };
  indices: Record<string, { last: number; changePct: number }>;
  stocks: Record<string, number[]>;
  fomc: { start: string; decision: string }[];
}

export const FIXTURE_PATH = fileURLToPath(new URL('../../fixtures/sample.json', import.meta.url));

export const FIXTURE_OVERLAY_PATH = fileURLToPath(new URL('../../fixtures/config-overlay.json', import.meta.url));

export function readFixtureOverlay(path = FIXTURE_OVERLAY_PATH): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readFixture(path = FIXTURE_PATH): FixtureFile {
  return JSON.parse(readFileSync(path, 'utf8')) as FixtureFile;
}

function rng(seed: number) {
  let x = seed % 2147483647;
  if (x <= 0) x += 2147483646;
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}

const gauss = (r: () => number) => {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
};

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const day = (s: string) => Date.parse(s.length === 10 ? s + 'T12:00:00Z' : s);

/** استيفاء لوغاريتمي-خطي بين العقد مع ثبات القيمة خارجها. */
function interp(knots: Knot[], t: number): number {
  if (t <= knots[0]![0]) return knots[0]![1];
  for (let i = 1; i < knots.length; i++) {
    const [t1, v1] = knots[i]!;
    if (t <= t1) {
      const [t0, v0] = knots[i - 1]!;
      const w = (t - t0) / (t1 - t0);
      return v0 > 0 && v1 > 0 ? Math.exp(Math.log(v0) + w * (Math.log(v1) - Math.log(v0))) : v0 + w * (v1 - v0);
    }
  }
  return knots[knots.length - 1]![1];
}

/** ضوضاء تبدأ وتنتهي بصفر عند كل عقدة كي تبقى قيم التصميم كما هي. */
function bridged(times: number[], knots: Knot[], sigma: number, r: () => number): number[] {
  const out = new Array<number>(times.length).fill(0);
  let i = 0;
  for (let k = 0; k <= knots.length; k++) {
    const a = k === 0 ? -Infinity : knots[k - 1]![0];
    const b = k === knots.length ? Infinity : knots[k]![0];
    const idx: number[] = [];
    while (i < times.length && times[i]! <= b) {
      if (times[i]! > a) idx.push(i);
      i++;
    }
    if (!idx.length) continue;
    const w = [0];
    for (let j = 0; j < idx.length; j++) w.push(w[j]! + gauss(r) * sigma);
    const n = w.length - 1;
    const open = !Number.isFinite(a) || !Number.isFinite(b);
    idx.forEach((ti, j) => {
      const x = j + 1;
      out[ti] = open ? w[x]! * 0.5 : w[x]! - (x / (n + (times[ti] === b ? 0 : 1))) * w[n]!;
      if (times[ti] === b) out[ti] = 0;
    });
  }
  return out;
}

function weekdays(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), new Date(from).getUTCDate(), 12); t <= to; t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(t);
  }
  return out;
}

function series(knotsIn: [string, number][], noisePct: number, times: number[], r: () => number, digits: number): DatedValue[] {
  const knots: Knot[] = knotsIn.map(([d, v]) => [day(d), v]);
  const noise = bridged(times, knots, noisePct / 100, r);
  return times.map((t, i) => ({ date: iso(t), value: +(interp(knots, t) * Math.exp(noise[i]!)).toFixed(digits) }));
}

function metalDaily(m: MetalFixture, endT: number, r: () => number): Bar[] {
  const weekStart = day(m.week.start);
  const rs = day(m.recent.start);
  const re = day(m.recent.end);
  const recent: Knot[] = m.recent.values
    .map((v, i) => [rs + (i * (re - rs)) / (m.recent.values.length - 1), v] as Knot)
    .filter(([t]) => t < weekStart - DAY / 2);
  const week: Knot[] = m.week.values.map((v, i) => [weekStart + i * DAY, v]);
  const knots: Knot[] = [...m.knots.map(([d, v]) => [day(d), v] as Knot).filter(([t]) => t < rs - DAY), ...recent, ...week].sort((a, b) => a[0] - b[0]);
  const times = weekdays(endT - 3 * 365 * DAY, endT);
  // نضيف أيام العقد في عطلة نهاية الأسبوع إلى أقرب يوم عمل عبر الاستيفاء فقط
  const sigma = m.noisePct / 100 / Math.sqrt(21);
  const noise = bridged(times, knots, sigma, r);
  const digits = m.knots[0]![1] > 500 ? 2 : 3;
  const bars: Bar[] = [];
  let prev: number | null = null;
  times.forEach((t, i) => {
    const close = +(interp(knots, t) * Math.exp(noise[i]!)).toFixed(digits);
    const open = prev ?? close;
    const hi = Math.max(open, close) * (1 + ((0.25 + 0.75 * r()) * m.rangePct) / 200);
    const lo = Math.min(open, close) * (1 - ((0.25 + 0.75 * r()) * m.rangePct) / 200);
    bars.push({ date: iso(t), open, high: +hi.toFixed(digits), low: +lo.toFixed(digits), close });
    prev = close;
  });
  return bars;
}

function metalTicks(m: MetalFixture, r: () => number): Tick[] {
  const end = Date.parse(m.hourly.end);
  const ds = Date.parse(m.detail.start);
  const de = ds + (m.detail.values.length - 1) * m.detail.stepMinutes * MIN;
  const hourly: Knot[] = m.hourly.values.map((v, i) => [end - (m.hourly.values.length - 1 - i) * 3600_000, v] as Knot).filter(([t]) => t < ds || t > de);
  const detail: Knot[] = m.detail.values.map((v, i) => [ds + i * m.detail.stepMinutes * MIN, v]);
  const knots = [...hourly, ...detail].sort((a, b) => a[0] - b[0]);
  const times: number[] = [];
  for (let t = end - 26 * 3600_000; t <= end; t += 5 * MIN) times.push(t);
  const noise = bridged(times, knots, 0.0004, r);
  const digits = m.hourly.values[0]! > 500 ? 2 : 3;
  return times.map((t, i) => ({ at: t, price: +(interp(knots, t) * Math.exp(noise[i]!)).toFixed(digits) }));
}

function quote(id: string, a: number[], at: number): StockQuote {
  const [last, changePct, atr, rsi, perfW, relVolume, avgM, sma20, sma50, dy] = a;
  return {
    id,
    last: last ?? null,
    changePct: changePct ?? null,
    atr: atr ?? null,
    rsi: rsi ?? null,
    perfW: perfW ?? null,
    relVolume: relVolume ?? null,
    avgValue: avgM !== undefined ? avgM * 1e6 : null,
    sma20: sma20 ?? null,
    sma50: sma50 ?? null,
    dividendYield: dy ?? null,
    asOf: at,
  };
}

/** إغلاقات تركيبية لأسهم جدول الحساسية تتبع تعرّض قطاعها للنفط والفائدة والدولار. */
function stockCloses(profile: SectorProfile, last: number, macro: MarketSnapshot['macro'], r: () => number): DatedValue[] {
  const n = 130;
  const oil = macro.brent.slice(-n - 1);
  const rates = macro.us10y.slice(-n - 1);
  const usd = macro.dollar.slice(-n - 1);
  const rets: number[] = [];
  for (let i = 1; i < oil.length; i++) {
    const ro = oil[i]!.value / oil[i - 1]!.value - 1;
    const dr = rates[i]!.value - rates[i - 1]!.value;
    const ru = usd[i]!.value / usd[i - 1]!.value - 1;
    rets.push(0.45 * profile.oil * ro + 0.06 * profile.rates * dr + 0.9 * profile.dollar * ru + gauss(r) * 0.0015);
  }
  const out: DatedValue[] = [];
  let p = last;
  for (let i = rets.length - 1; i >= 0; i--) {
    out.unshift({ date: oil[i + 1]!.date, value: +p.toFixed(2) });
    p = p / (1 + rets[i]!);
  }
  return out;
}

export function buildFixtureSnapshot(cfg: AppConfig, file: FixtureFile = readFixture()): { snapshot: MarketSnapshot; now: number } {
  const now = Date.parse(file.now);
  const r = rng(file.seed);
  const s = emptySnapshot('fixture');
  const riyadhToday = Date.parse(new Date(now + 3 * 3600_000).toISOString().slice(0, 10) + 'T12:00:00Z');

  for (const metal of ['gold', 'silver'] as const) {
    const m = file.metals[metal];
    s.daily[metal] = metalDaily(m, riyadhToday, r);
    s.ticks[metal] = metalTicks(m, r);
    const lastTick = s.ticks[metal][s.ticks[metal].length - 1]!;
    const bars = s.daily[metal];
    const lastBar = bars[bars.length - 1]!;
    lastBar.close = lastTick.price;
    lastBar.high = Math.max(lastBar.high, lastTick.price);
    lastBar.low = Math.min(lastBar.low, lastTick.price);
    s.spot[metal] = { price: lastTick.price, at: lastTick.at, prevClose: bars[bars.length - 2]?.close ?? null, source: 'fixture' };
  }

  const times = weekdays(riyadhToday - 3 * 365 * DAY, riyadhToday);
  const ms = file.macro.series;
  s.macro = {
    fedTarget: file.macro.fedTarget,
    fedProjection: file.macro.fedProjection,
    fedAsOf: file.macro.fedTarget.at(-1)?.date ?? null,
    dollar: series(ms.dollar.knots, ms.dollar.noisePct / Math.sqrt(21), times, r, 3),
    realYield: series(ms.realYield.knots, ms.realYield.noisePct / Math.sqrt(21), times, r, 3),
    us10y: series(ms.us10y.knots, ms.us10y.noisePct / Math.sqrt(21), times, r, 3),
    brent: series(ms.brent.knots, ms.brent.noisePct / Math.sqrt(21), times, r, 2),
    gvz: series(ms.gvz.knots, ms.gvz.noisePct / Math.sqrt(21), times, r, 2),
    cpiCore: file.macro.cpi.core.map(([date, value]) => ({ date, value })),
    cpiHeadline: file.macro.cpi.headline.map(([date, value]) => ({ date, value })),
  };

  const tuesdays: number[] = [];
  for (let t = day(file.cot.start); t <= riyadhToday; t += 7 * DAY) tuesdays.push(t);
  s.cot = series(file.cot.knots, file.cot.noisePct / 2, tuesdays, r, 0);

  // آخر إغلاق لكل سوق قبل لحظة العينة: أسعار الأسهم والمؤشر إغلاقات وليست لحظية
  const lastClose = (market: 'sa' | 'us'): number => {
    for (let d = 0; d < 10; d++) {
      const w = sessionWindow(cfg.app.sessions[market], new Date(now - d * 86400_000));
      if (w.isTradingDay && w.close.getTime() <= now) return w.close.getTime();
    }
    return now;
  };
  const close = lastClose('sa');
  const usClose = lastClose('us');
  for (const [id, a] of Object.entries(file.stocks)) {
    const market = cfg.universe.stocks.find((u) => u.id === id)?.market ?? 'sa';
    s.stocks[id] = quote(id, a, market === 'us' ? usClose : close);
  }
  for (const id of cfg.universe.sensitivityRows) {
    const u = cfg.universe.stocks.find((x) => x.id === id);
    const prof = u && cfg.sectors[u.sector];
    const last = s.stocks[id]?.last;
    if (prof && last) s.stockCloses[id] = stockCloses(prof, last, s.macro, r);
  }
  for (const [k, v] of Object.entries(file.indices)) s.indices[k] = { last: v.last, changePct: v.changePct, asOf: close };
  s.fomc = file.fomc;
  for (const key of Object.keys(cfg.app.sources)) s.sources[key] = { key, ok: true, asOf: now };
  return { snapshot: s, now };
}
