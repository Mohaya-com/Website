/**
 * مهام جلب البيانات الحية من المصادر المجانية. كل مهمة تحدّث اللقطة وحالة مصدرها وتحفظ ما جلبته في القاعدة.
 * فشل مصدر لا يمسح بياناته السابقة: تبقى آخر قيمة معروفة مع حالة "متعطل" ووقتها الحقيقي.
 */
import { zonedParts, type Bar, type DatedValue, type Metal } from '@meyar/core';
import type { Ctx } from '../../context';
import type { MacroData, StockQuote } from '../types';
import { getJson, type Fetcher } from './fetch';
import {
  dailyCloses, fedProjectionFrom, parseBlsCpiSchedule, fedTargetPoints, fill, fundToOunce, parseCftc, parseFomcCalendar, parseFredCsv,
  parseNasdaqHistory, parseTvScan, parseYahooChart,
} from './parse';
import { pruneTicks, saveBars, saveSeries, saveTicks, SERIES, stockSymbol } from './persist';

const METALS: Metal[] = ['gold', 'silver'];
const MIN = 60_000;
const DAY = 86_400_000;
const isoDate = (t: number) => new Date(t).toISOString().slice(0, 10);

export interface JobDef {
  key: string;
  /** مفاتيح المصادر في config/app.json → sources التي تحدّثها المهمة. */
  sources: string[];
  everyMs: (ctx: Ctx) => number;
  /** مهام يجب أن تنجح أولاً عند بدء التشغيل. */
  after?: string[];
  run: (ctx: Ctx, f: Fetcher) => Promise<void>;
}

function mark(ctx: Ctx, key: string, ok: boolean, asOf: number | null, error?: string) {
  ctx.store.update((s) => {
    const prev = s.sources[key];
    s.sources[key] = ok ? { key, ok, asOf } : { key, ok, asOf: prev?.asOf ?? null, error };
  });
}

/** قيمة عمود من صف الماسح (null إن غابت). */
const col = (r: Record<string, number | null>, c: string): number | null => r[c] ?? null;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function tvScan(ctx: Ctx, f: Fetcher, market: string, tickers: string[], columns: string[]) {
  const tv = ctx.cfg.app.providers.tradingView;
  const body = JSON.stringify({ symbols: { tickers }, columns });
  return parseTvScan(await getJson(f, fill(tv.scanUrl, { market }), { method: 'POST', body, headers: { 'content-type': 'application/json' } }), columns);
}

/** السعر الفوري للذهب والفضة، مع الإغلاق السابق المشتق من نسبة التغير. */
export const spotJob: JobDef = {
  key: 'spot',
  sources: ['spot', 'ticks'],
  everyMs: (ctx) => ctx.cfg.app.refresh.spotSeconds! * 1000,
  async run(ctx, f) {
    const tv = ctx.cfg.app.providers.tradingView;
    const keep = ctx.cfg.app.providers.tickKeepHours * 3600_000;
    const rows = await tvScan(ctx, f, tv.spotMarket, METALS.map((m) => tv.spot[m]), ['close', 'change', 'update_time']);
    let latest: number | null = null;
    for (const metal of METALS) {
      const r = rows.get(tv.spot[metal]);
      const price = r ? col(r, 'close') : null;
      if (!r || price === null) continue;
      const upd = col(r, 'update_time');
      const change = col(r, 'change');
      const at = upd ? upd * 1000 : ctx.clock.now();
      const prevClose = change !== null ? Math.round((price / (1 + change / 100)) * 1e4) / 1e4 : null;
      const cur = ctx.store.get().spot[metal];
      if (!cur || cur.at !== at || cur.price !== price || (prevClose !== null && cur.prevClose !== prevClose)) {
        ctx.store.pushTick(metal, price, at, 'spot', keep, prevClose);
        await saveTicks(ctx, metal, [{ at, price }], 'tradingview');
      }
      latest = Math.max(latest ?? 0, at);
    }
    if (latest === null) throw new Error('TradingView: لا يوجد سعر للذهب أو الفضة');
    mark(ctx, 'spot', true, latest);
    mark(ctx, 'ticks', true, latest);
  },
};

/** يستكمل فجوات آخر يومين في الأسعار اللحظية من عقود Yahoo الآجلة بعد معايرتها على السعر الفوري الحالي. */
export const intradayJob: JobDef = {
  key: 'intraday',
  sources: ['ticks'],
  after: ['spot'],
  everyMs: (ctx) => ctx.cfg.app.refresh.intradayMinutes! * MIN,
  async run(ctx, f) {
    const y = ctx.cfg.app.providers.yahoo;
    const keep = ctx.cfg.app.providers.tickKeepHours * 3600_000;
    const now = ctx.clock.now();
    const gapMs = y.backfillGapMinutes * MIN;
    for (const metal of METALS) {
      const spot = ctx.store.get().spot[metal];
      if (!spot) continue;
      const ticks = ctx.store.get().ticks[metal];
      const from = now - Math.min(keep, DAY);
      const covered = ticks.length > 0 && ticks[0]!.at <= from && ticks.every((t, i) => i === 0 || t.at - ticks[i - 1]!.at <= gapMs || t.at < from);
      if (covered) continue;
      const chart = parseYahooChart(await getJson(f, fill(y.chartUrl, { symbol: y.intraday[metal], interval: y.intradayInterval, range: y.intradayRange })));
      const ref = chart.last ?? chart.points[chart.points.length - 1]?.close;
      if (!ref || !chart.points.length) continue;
      const factor = spot.price / ref;
      const digits = metal === 'gold' ? 2 : 4;
      const near = (t: number) => ticks.some((x) => Math.abs(x.at - t) < y.backfillMatchMinutes * MIN);
      const add = chart.points
        .filter((p) => p.t >= now - keep && p.t < spot.at && !near(p.t))
        .map((p) => ({ at: p.t, price: Math.round(p.close * factor * 10 ** digits) / 10 ** digits }));
      if (!add.length) continue;
      ctx.store.update((s) => {
        s.ticks[metal] = [...s.ticks[metal], ...add].sort((a, b) => a.at - b.at).filter((t) => t.at >= now - keep);
      });
      await saveTicks(ctx, metal, add, `yahoo:${y.intraday[metal]}`);
    }
    await pruneTicks(ctx, now - keep);
    mark(ctx, 'ticks', true, ctx.store.get().spot.gold?.at ?? now);
  },
};

/** شموع يومية للمعادن من صندوقي GLD وSLV في Nasdaq، محوّلة إلى سعر الأونصة. */
export const metalsHistoryJob: JobDef = {
  key: 'metalsHistory',
  sources: ['metalsHistory'],
  after: ['spot'],
  everyMs: (ctx) => ctx.cfg.app.refresh.dailyHistoryHours! * 3600_000,
  async run(ctx, f) {
    const n = ctx.cfg.app.providers.nasdaq;
    const now = ctx.clock.now();
    const to = isoDate(now);
    const from = isoDate(now - n.years * 365 * DAY);
    let latest: number | null = null;
    for (const metal of METALS) {
      const spot = ctx.store.get().spot[metal];
      if (!spot) throw new Error('لا يوجد سعر فوري لمعايرة الصندوق');
      const fund = parseNasdaqHistory(await getJson(f, fill(n.historyUrl, { symbol: n.funds[metal], from, to })));
      const last = fund[fund.length - 1];
      if (!last) throw new Error(`Nasdaq: لا توجد شموع لـ ${n.funds[metal]}`);
      // آخر شمعة للصندوق تقابل إغلاق اليوم السابق للسعر الفوري، إلا إن كانت لليوم نفسه بتوقيت نيويورك.
      const nyToday = (() => {
        const p = zonedParts(now, 'America/New_York');
        return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
      })();
      const ref = last.date === nyToday ? spot.price : spot.prevClose ?? spot.price;
      const bars: Bar[] = fundToOunce(fund, last.close / ref, metal === 'gold' ? 2 : 3);
      ctx.store.update((s) => {
        s.daily[metal] = bars;
      });
      await saveBars(ctx, metal, bars, `nasdaq:${n.funds[metal]}`);
      latest = Math.max(latest ?? 0, Date.parse(last.date + 'T21:00:00Z'));
    }
    mark(ctx, 'metalsHistory', true, latest);
  },
};

/** أسعار الأسهم ومؤشراتها الفنية والمؤشرات العامة من ماسح TradingView. */
export const stocksJob: JobDef = {
  key: 'stocks',
  sources: ['saStocks', 'usStocks'],
  everyMs: (ctx) => ctx.cfg.app.refresh.stocksMinutes! * MIN,
  async run(ctx, f) {
    const tv = ctx.cfg.app.providers.tradingView;
    const cols = tv.stockColumns;
    const { stocks, indices } = ctx.cfg.universe;
    const failed: string[] = [];
    for (const market of ['sa', 'us'] as const) {
      const list = stocks.filter((s) => s.market === market);
      const idx = Object.entries(indices).filter(([, v]) => v.tv.startsWith('TADAWUL:') === (market === 'sa'));
      const key = market === 'sa' ? 'saStocks' : 'usStocks';
      try {
        const rows = await tvScan(ctx, f, tv.stockMarkets[market], [...list.map((s) => s.tv), ...idx.map(([, v]) => v.tv)], cols);
        const quotes: StockQuote[] = [];
        for (const u of list) {
          const r = rows.get(u.tv);
          const last = r ? col(r, 'close') : null;
          if (!r || last === null) continue;
          const avgVol = col(r, 'average_volume_10d_calc');
          const upd = col(r, 'update_time');
          quotes.push({
            id: u.id,
            last,
            changePct: col(r, 'change'),
            atr: col(r, 'ATR'),
            rsi: col(r, 'RSI'),
            perfW: col(r, 'Perf.W'),
            relVolume: col(r, 'relative_volume_10d_calc'),
            avgValue: avgVol !== null ? avgVol * last : null,
            sma20: col(r, 'SMA20'),
            sma50: col(r, 'SMA50'),
            dividendYield: col(r, 'dividends_yield_current'),
            asOf: upd ? upd * 1000 : null,
          });
        }
        if (!quotes.length) throw new Error('TradingView: لا توجد أسعار للأسهم');
        ctx.store.update((s) => {
          for (const q of quotes) s.stocks[q.id] = q;
          for (const [k, v] of idx) {
            const r = rows.get(v.tv);
            const last = r ? col(r, 'close') : null;
            if (r && last !== null) {
              const upd = col(r, 'update_time');
              s.indices[k] = { last, changePct: col(r, 'change'), asOf: upd ? upd * 1000 : null };
            }
          }
        });
        mark(ctx, key, true, Math.max(...quotes.map((q) => q.asOf ?? 0)) || ctx.clock.now());
      } catch (e) {
        mark(ctx, key, false, null, errText(e));
        failed.push(`${key}: ${errText(e)}`);
      }
    }
    if (failed.length) throw new Error(failed.join(' · '));
  },
};

/** إغلاقات يومية لأسهم جدول الحساسية من Yahoo Finance. */
export const stockHistoryJob: JobDef = {
  key: 'stockHistory',
  sources: ['stockHistory'],
  everyMs: (ctx) => ctx.cfg.app.refresh.dailyHistoryHours! * 3600_000,
  async run(ctx, f) {
    const y = ctx.cfg.app.providers.yahoo;
    let latest: number | null = null;
    const failed: string[] = [];
    for (const id of ctx.cfg.universe.sensitivityRows) {
      const u = ctx.cfg.universe.stocks.find((s) => s.id === id);
      if (!u?.yahoo) continue;
      try {
        const chart = parseYahooChart(await getJson(f, fill(y.chartUrl, { symbol: u.yahoo, interval: '1d', range: y.stockRange })));
        const closes = dailyCloses(chart.points, chart.gmtoffset);
        if (!closes.length) throw new Error('لا توجد إغلاقات');
        ctx.store.update((s) => {
          s.stockCloses[id] = closes;
        });
        await saveBars(ctx, stockSymbol(id), closes.map((c) => ({ date: c.date, high: c.value, low: c.value, close: c.value })), `yahoo:${u.yahoo}`);
        latest = Math.max(latest ?? 0, Date.parse(closes[closes.length - 1]!.date + 'T12:00:00Z'));
      } catch (e) {
        failed.push(`${id}: ${errText(e)}`);
      }
    }
    if (failed.length) {
      mark(ctx, 'stockHistory', false, null, failed.join(' · '));
      throw new Error(failed.join(' · '));
    }
    mark(ctx, 'stockHistory', true, latest);
  },
};

/** الفائدة والدولار والنفط والعوائد وتذبذب الذهب والتضخم من FRED. */
export const macroJob: JobDef = {
  key: 'macro',
  sources: ['macro'],
  everyMs: (ctx) => ctx.cfg.app.refresh.macroHours! * 3600_000,
  async run(ctx, f) {
    const fr = ctx.cfg.app.providers.fred;
    const now = ctx.clock.now();
    const from = isoDate(now - fr.years * 365 * DAY);
    const fedFrom = isoDate(now - fr.fedYears * 365 * DAY);
    const get = async (id: string, cosd: string) => parseFredCsv(await f.text(fill(fr.csvUrl, { id, from: cosd })));
    const keys = Object.keys(fr.series) as (keyof typeof fr.series)[];
    const jobs: [string, string, string][] = [
      ...keys.map((k) => [`macro:${k}`, fr.series[k], k.startsWith('cpi') ? fedFrom : from] as [string, string, string]),
      [SERIES.fedLower, fr.fedLower, fedFrom],
      [SERIES.fedUpper, fr.fedUpper, fedFrom],
      [SERIES.fedProjection, fr.fedProjection, fedFrom],
    ];
    const results = await Promise.allSettled(jobs.map(([, id, cosd]) => get(id, cosd)));
    const got = new Map<string, DatedValue[]>();
    const failed: string[] = [];
    results.forEach((r, i) => {
      const [sid, id] = jobs[i]!;
      if (r.status === 'fulfilled' && r.value.length) got.set(sid, r.value);
      else failed.push(`${id}: ${r.status === 'rejected' ? errText(r.reason) : 'فارغة'}`);
    });
    ctx.store.update((s) => {
      for (const k of keys) {
        const v = got.get(`macro:${k}`);
        if (v) (s.macro[k as keyof MacroData] as DatedValue[]) = v;
      }
      const lo = got.get(SERIES.fedLower);
      const up = got.get(SERIES.fedUpper);
      if (lo && up) {
        s.macro.fedTarget = fedTargetPoints(lo, up);
        s.macro.fedAsOf = up.at(-1)?.date ?? null;
      }
      const proj = got.get(SERIES.fedProjection);
      if (proj) s.macro.fedProjection = fedProjectionFrom(proj, now);
    });
    for (const [sid, pts] of got) await saveSeries(ctx, sid, pts, `fred:${jobs.find((j) => j[0] === sid)![1]}`);
    const us10y = got.get('macro:us10y') ?? ctx.store.get().macro.us10y;
    const asOf = us10y.length ? Date.parse(us10y[us10y.length - 1]!.date + 'T21:00:00Z') : null;
    if (failed.length) {
      mark(ctx, 'macro', false, asOf, failed.join(' · '));
      throw new Error(failed.join(' · '));
    }
    mark(ctx, 'macro', true, asOf);
  },
};

/** صافي مراكز المضاربين في عقود الذهب الآجلة من تقرير CFTC الأسبوعي. */
export const cotJob: JobDef = {
  key: 'cot',
  sources: ['cot'],
  everyMs: (ctx) => ctx.cfg.app.refresh.cotHours! * 3600_000,
  async run(ctx, f) {
    const c = ctx.cfg.app.providers.cftc;
    const pts = parseCftc(await getJson(f, fill(c.url, { code: c.gold, limit: c.weeks })));
    if (!pts.length) throw new Error('CFTC: لا توجد بيانات');
    ctx.store.update((s) => {
      s.cot = pts;
    });
    await saveSeries(ctx, SERIES.cot, pts, `cftc:${c.gold}`);
    mark(ctx, 'cot', true, Date.parse(pts[pts.length - 1]!.date + 'T00:00:00Z'));
  },
};

/** مواعيد اجتماعات الفيدرالي من صفحة التقويم الرسمية. */
export const fomcJob: JobDef = {
  key: 'fomc',
  sources: ['fomc'],
  everyMs: (ctx) => ctx.cfg.app.refresh.eventsHours! * 3600_000,
  async run(ctx, f) {
    const meetings = parseFomcCalendar(await f.text(ctx.cfg.app.providers.fomc.url));
    ctx.store.update((s) => {
      s.fomc = meetings;
    });
    mark(ctx, 'fomc', true, ctx.clock.now());
  },
};

/** مواعيد صدور التضخم من جدول BLS الرسمي. */
export const cpiScheduleJob: JobDef = {
  key: 'cpiSchedule',
  sources: ['bls'],
  everyMs: (ctx) => ctx.cfg.app.refresh.eventsHours! * 3600_000,
  async run(ctx, f) {
    const rel = parseBlsCpiSchedule(await f.text(ctx.cfg.app.providers.bls.cpiUrl));
    ctx.store.update((s) => {
      s.cpiReleases = rel;
    });
    mark(ctx, 'bls', true, ctx.clock.now());
  },
};

export const JOBS: JobDef[] = [spotJob, intradayJob, metalsHistoryJob, stocksJob, stockHistoryJob, macroJob, cotJob, fomcJob, cpiScheduleJob];

/** يشغّل مهمة ويسجّل فشلها في حالة مصادرها دون رمي الخطأ. */
export async function runJob(ctx: Ctx, f: Fetcher, job: JobDef): Promise<{ ok: boolean; error?: string }> {
  const before = Object.fromEntries(job.sources.map((k) => [k, ctx.store.get().sources[k]]));
  try {
    await job.run(ctx, f);
    return { ok: true };
  } catch (e) {
    const error = errText(e);
    // المصادر التي لم تحدّث المهمة حالتها بنفسها تُعلَّم متعطلة؛ ما حدّثته (نجاحاً أو فشلاً) يبقى كما هو.
    for (const k of job.sources) if (ctx.store.get().sources[k] === before[k]) mark(ctx, k, false, null, error);
    return { ok: false, error };
  }
}
