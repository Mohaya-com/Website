/** الأسعار الحية، الرسم حسب الفترة، المستويات، وبيانات الشاشة الرئيسية. */
import {
  axisLabel, computeLevels, fmtHeaderDate, goldSilverRatio, nearestLevels, fmtNum, countdown,
  type HistoryDTO, type HomeDTO, type LevelDTO, type LiveDTO, type Metal, type SpotDTO, type Timeframe, type BannerDTO,
} from '@meyar/core';
import type { Ctx } from '../context';
import { buildCalendar } from './events';
import { meta, sourceRef } from './meta';

export const TIMEFRAMES: Timeframe[] = ['hour', 'day', 'week', 'month', 'year'];
const MIN = 60_000;

export function spotDTO(ctx: Ctx, metal: Metal): SpotDTO | null {
  const q = ctx.store.get().spot[metal];
  if (!q) return null;
  return {
    metal,
    price: q.price,
    at: new Date(q.at).toISOString(),
    prevClose: q.prevClose,
    changePct: q.prevClose ? (q.price / q.prevClose - 1) * 100 : null,
  };
}

export function liveView(ctx: Ctx): LiveDTO {
  const gold = spotDTO(ctx, 'gold');
  const silver = spotDTO(ctx, 'silver');
  return {
    mode: ctx.mode,
    now: new Date(ctx.clock.now()).toISOString(),
    usdSar: ctx.cfg.app.usdSar,
    gold,
    silver,
    ratio: gold && silver ? goldSilverRatio(gold.price, silver.price) : null,
    source: sourceRef(ctx, 'spot'),
  };
}

/** سلسلة زمنية خام لكل فترة: اللحظية للساعة واليوم، والإغلاقات اليومية لما بعدها، مع السعر الحالي في آخرها. */
function rawSeries(ctx: Ctx, metal: Metal, spanMinutes: number): { t: number; v: number }[] {
  const s = ctx.store.get();
  const spot = s.spot[metal];
  if (spanMinutes <= 1440) {
    const ticks = s.ticks[metal].map((x) => ({ t: x.at, v: x.price }));
    if (spot && (!ticks.length || spot.at > ticks[ticks.length - 1]!.t)) ticks.push({ t: spot.at, v: spot.price });
    return ticks;
  }
  const out = s.daily[metal].map((b) => ({ t: Date.parse(b.date + 'T21:00:00Z'), v: b.close }));
  if (spot) {
    while (out.length && out[out.length - 1]!.t >= spot.at) out.pop();
    out.push({ t: spot.at, v: spot.price });
  }
  return out;
}

/** يأخذ N عينة متساوية التباعد، كل عينة آخر قيمة معروفة عند لحظتها. */
function sample(series: { t: number; v: number }[], end: number, spanMs: number, n: number) {
  const times: number[] = [];
  const values: number[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = end - spanMs + (i * spanMs) / (n - 1);
    while (j + 1 < series.length && series[j + 1]!.t <= t + 1) j++;
    times.push(t);
    values.push(series[j]!.v);
  }
  return { times, values };
}

export function historyView(ctx: Ctx, metal: Metal, tf: Timeframe): HistoryDTO | null {
  const def = ctx.cfg.app.chart.timeframes[tf];
  if (!def) return null;
  const series = rawSeries(ctx, metal, def.spanMinutes);
  if (series.length < 2) return null;
  const end = series[series.length - 1]!.t;
  const span = def.spanMinutes * MIN;
  const { times, values } = sample(series, end, span, def.points);
  const n = values.length;
  const nLabels = ctx.cfg.app.chart.xLabels;
  const year = new Date(ctx.clock.now()).getUTCFullYear();
  const xLabels = Array.from({ length: nLabels }, (_, i) => axisLabel(times[Math.ceil((i * (n - 1)) / (nLabels - 1))]!, def.axis, year));

  let event: HistoryDTO['event'] = null;
  if (ctx.cfg.app.chart.eventMarker.includes(tf)) {
    const step = span / (n - 1);
    const hit = buildCalendar(ctx)
      .filter((e) => e.impact === 3 && e.status === 'released' && e.at >= times[0]! && e.at <= end)
      .sort((a, b) => b.at - a.at)[0];
    if (hit) event = { index: Math.min(n - 1, Math.max(0, Math.round((hit.at - times[0]!) / step))), label: hit.short };
  }
  const first = values[0]!;
  const last = values[n - 1]!;
  const label = def.label + (event && tf === 'hour' ? ` · حول ${event.label}` : '');
  return {
    metal,
    tf,
    label,
    values,
    times: times.map((t) => new Date(t).toISOString()),
    xLabels,
    event,
    first,
    last,
    change: last - first,
    changePct: (last / first - 1) * 100,
    high: Math.max(...values),
    low: Math.min(...values),
    source: sourceRef(ctx, def.spanMinutes <= 1440 ? 'ticks' : 'metalsHistory'),
  };
}

const levelDTO = (l: { price: number; kind: 'resistance' | 'support'; label: string; strength: 1 | 2 | 3; touches: number } | null): LevelDTO | null =>
  l ? { price: l.price, kind: l.kind, label: l.label, strength: l.strength, touches: l.touches } : null;

/** مستويات الدعم والمقاومة لمعدن. */
export function levelsFor(ctx: Ctx, metal: Metal, maxAbove = 2, maxBelow = 3) {
  const s = ctx.store.get();
  const spot = s.spot[metal]?.price;
  if (!spot) return [];
  return computeLevels(s.daily[metal], spot, ctx.cfg.app.levels[metal], maxAbove, maxBelow);
}

/** بطاقة الحدث في الرئيسية: نتيجة آخر حدث عالي التأثير خلال 24 ساعة، وإلا الحدث القادم. */
export function homeBanner(ctx: Ctx): BannerDTO | null {
  const now = ctx.clock.now();
  const cal = buildCalendar(ctx);
  const recent = cal.filter((e) => e.status === 'released' && e.impact === 3 && now - e.at <= 24 * 3600_000).sort((a, b) => b.at - a.at)[0];
  if (recent) {
    const actual = recent.rows.find((r) => r.k === 'الفعلي')?.v;
    const title = recent.type === 'fomc' && actual ? `الفيدرالي ${actual.replace(/^رفع إلى/, 'رفع الفائدة إلى').replace(/^خفض إلى/, 'خفض الفائدة إلى').replace(/^تثبيت عند/, 'ثبّت الفائدة عند')}` : `${recent.short}: صدرت النتيجة`;
    const m = recent.goldMovePct;
    const text = m === null ? 'تابع أثر النتيجة على الذهب في صفحة الأحداث' : `الذهب ${m < 0 ? 'هبط' : 'صعد'} ${fmtNum(Math.abs(m), 1)}% ${recent.rows.find((r) => r.k === 'أثره على الذهب')?.v.includes('دقائق') ? 'خلال دقائق من القرار' : 'يوم الحدث'}`;
    return { kind: 'result', title, text, eventId: recent.id };
  }
  const next = cal.find((e) => e.status === 'upcoming');
  if (!next) return null;
  const c = countdown(next.at - now);
  const inText = c.d > 0 ? `بعد ${c.d} ${c.d === 1 ? 'يوم' : c.d === 2 ? 'يومين' : 'أيام'}` : `بعد ${c.h} س ${c.m} د`;
  return {
    kind: 'upcoming',
    title: `${next.short} · ${next.when}`,
    text: `${inText}${next.pricedMovePct !== null ? ` · الحركة المسعّرة للذهب ±${fmtNum(next.pricedMovePct, 1)}%` : ''}`,
    eventId: next.id,
  };
}

export function homeView(ctx: Ctx, unread: number): HomeDTO {
  const lv = (m: Metal) => {
    const n = nearestLevels(levelsFor(ctx, m));
    return { resistance: levelDTO(n.resistance), support: levelDTO(n.support) };
  };
  return {
    meta: meta(ctx, ['spot', 'ticks', 'metalsHistory', 'fomc', 'config']),
    headerDate: fmtHeaderDate(ctx.clock.now()),
    banner: homeBanner(ctx),
    levels: { gold: lv('gold'), silver: lv('silver') },
    usdSar: ctx.cfg.app.usdSar,
    unread,
  };
}


