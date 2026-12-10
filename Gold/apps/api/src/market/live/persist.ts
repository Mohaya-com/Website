/** حفظ بيانات السوق في القاعدة وتحميلها عند بدء التشغيل، كي تعمل الشاشات فوراً ولو تعطّل مصدر. */
import { asc, gte, lt, sql } from 'drizzle-orm';
import type { Bar, DatedValue, Metal } from '@meyar/core';
import type { Ctx } from '../../context';
import { dailyBars, priceTicks, seriesPoints } from '../../db/schema';
import type { MacroData } from '../types';
import { fedProjectionFrom, fedTargetPoints } from './parse';

const CHUNK = 500;
const chunks = <T>(a: T[]) => Array.from({ length: Math.ceil(a.length / CHUNK) }, (_, i) => a.slice(i * CHUNK, (i + 1) * CHUNK));

export async function saveTicks(ctx: Ctx, metal: Metal, ticks: { at: number; price: number }[], source: string) {
  for (const c of chunks(ticks)) {
    if (!c.length) continue;
    await ctx.db
      .insert(priceTicks)
      .values(c.map((t) => ({ metal, at: new Date(t.at), price: t.price, source })))
      .onConflictDoUpdate({ target: [priceTicks.metal, priceTicks.at], set: { price: sql`excluded.price`, source: sql`excluded.source` } });
  }
}

export async function pruneTicks(ctx: Ctx, before: number) {
  await ctx.db.delete(priceTicks).where(lt(priceTicks.at, new Date(before)));
}

export async function saveBars(ctx: Ctx, symbol: string, bars: Bar[], source: string) {
  for (const c of chunks(bars)) {
    if (!c.length) continue;
    await ctx.db
      .insert(dailyBars)
      .values(c.map((b) => ({ symbol, date: b.date, open: b.open ?? null, high: b.high, low: b.low, close: b.close, source })))
      .onConflictDoUpdate({
        target: [dailyBars.symbol, dailyBars.date],
        set: { open: sql`excluded.open`, high: sql`excluded.high`, low: sql`excluded.low`, close: sql`excluded.close`, source: sql`excluded.source` },
      });
  }
}

export async function saveSeries(ctx: Ctx, seriesId: string, points: DatedValue[], source: string) {
  for (const c of chunks(points)) {
    if (!c.length) continue;
    await ctx.db
      .insert(seriesPoints)
      .values(c.map((p) => ({ seriesId, date: p.date, value: p.value, source })))
      .onConflictDoUpdate({ target: [seriesPoints.seriesId, seriesPoints.date], set: { value: sql`excluded.value`, source: sql`excluded.source` } });
  }
}

/** المعرفات المحفوظة في series_points. */
export const SERIES = { fedLower: 'fed:lower', fedUpper: 'fed:upper', fedProjection: 'fed:projection', cot: 'cot:gold' } as const;
export const stockSymbol = (id: string) => `stock:${id}`;

/** يملأ اللقطة من القاعدة: آخر الأسعار اللحظية، والشموع، والسلاسل. يعيد عدد ما حُمّل. */
export async function loadCache(ctx: Ctx): Promise<{ ticks: number; bars: number; series: number }> {
  const now = ctx.clock.now();
  const keep = ctx.cfg.app.providers.tickKeepHours * 3600_000;
  const tickRows = await ctx.db.select().from(priceTicks).where(gte(priceTicks.at, new Date(now - keep))).orderBy(asc(priceTicks.at));
  const barRows = await ctx.db.select().from(dailyBars).orderBy(asc(dailyBars.date));
  const seriesRows = await ctx.db.select().from(seriesPoints).orderBy(asc(seriesPoints.date));

  const bySeries = new Map<string, DatedValue[]>();
  for (const r of seriesRows) {
    const a = bySeries.get(r.seriesId) ?? [];
    a.push({ date: r.date, value: r.value });
    bySeries.set(r.seriesId, a);
  }
  const sourcesAsOf = (pts: { date: string }[]) => (pts.length ? Date.parse(pts[pts.length - 1]!.date + 'T00:00:00Z') : null);

  ctx.store.update((s) => {
    for (const metal of ['gold', 'silver'] as const) {
      const ticks = tickRows.filter((r) => r.metal === metal).map((r) => ({ at: r.at.getTime(), price: r.price }));
      if (ticks.length) {
        s.ticks[metal] = ticks;
        const last = ticks[ticks.length - 1]!;
        s.spot[metal] = { price: last.price, at: last.at, prevClose: null, source: 'cache' };
      }
      const bars = barRows.filter((r) => r.symbol === metal).map((r) => ({ date: r.date, ...(r.open !== null ? { open: r.open } : {}), high: r.high, low: r.low, close: r.close }));
      if (bars.length) {
        s.daily[metal] = bars;
        const spot = s.spot[metal];
        if (spot) {
          const today = new Date(spot.at).toISOString().slice(0, 10);
          spot.prevClose = [...bars].reverse().find((b) => b.date < today)?.close ?? null;
        }
      }
    }
    for (const r of barRows) {
      if (!r.symbol.startsWith('stock:')) continue;
      const id = r.symbol.slice(6);
      (s.stockCloses[id] ??= []).push({ date: r.date, value: r.close });
    }
    const macroKeys = Object.keys(ctx.cfg.app.providers.fred.series) as (keyof MacroData & keyof typeof ctx.cfg.app.providers.fred.series)[];
    for (const k of macroKeys) {
      const pts = bySeries.get(`macro:${k}`);
      if (pts?.length) (s.macro[k] as DatedValue[]) = pts;
    }
    const lo = bySeries.get(SERIES.fedLower);
    const up = bySeries.get(SERIES.fedUpper);
    if (lo?.length && up?.length) {
      s.macro.fedTarget = fedTargetPoints(lo, up);
      s.macro.fedAsOf = up.at(-1)?.date ?? null;
    }
    const proj = bySeries.get(SERIES.fedProjection);
    if (proj?.length) s.macro.fedProjection = fedProjectionFrom(proj, now);
    const cot = bySeries.get(SERIES.cot);
    if (cot?.length) s.cot = cot;

    // حالة المصادر من البيانات المحفوظة: صحيحة بتاريخ آخر قيمة، وتُحدَّث مع أول جلب ناجح.
    const mark = (key: string, asOf: number | null) => {
      if (asOf !== null) s.sources[key] = { key, ok: true, asOf };
    };
    mark('spot', s.spot.gold?.at ?? null);
    mark('ticks', s.spot.gold?.at ?? null);
    mark('metalsHistory', sourcesAsOf(s.daily.gold));
    mark('macro', sourcesAsOf(s.macro.us10y));
    mark('cot', sourcesAsOf(s.cot));
    const anyStock = Object.values(s.stockCloses)[0];
    mark('stockHistory', anyStock ? sourcesAsOf(anyStock) : null);
  });
  return { ticks: tickRows.length, bars: barRows.length, series: seriesRows.length };
}
