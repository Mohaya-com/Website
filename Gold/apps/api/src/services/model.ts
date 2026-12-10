/** حسابات النموذج المشتركة: عوامل الذهب، حالة السوق، التذبذب، والاختبار الرجعي للإشارات. */
import {
  blendVol, buildGoldDrivers, classifyRegime, computeLevels, decideSignal, evaluateExit, realizedVol, etToUtc,
  type Bar, type DatedValue, type DriverSignal, type Regime, type SignalRecord,
} from '@meyar/core';
import type { Ctx } from '../context';
import { buildCalendar } from './events';

const DAY = 86400000;

/** فهرس آخر عنصر تاريخه ≤ date (بحث ثنائي). */
function upto<T extends { date: string }>(xs: T[], date: string): number {
  let lo = 0;
  let hi = xs.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]!.date <= date) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

const toDated = (bars: Bar[]): DatedValue[] => bars.map((b) => ({ date: b.date, value: b.close }));

/** عوامل الذهب الآن (للتنبؤ والمساعد). */
export function currentDrivers(ctx: Ctx): DriverSignal[] {
  const s = ctx.store.get();
  const now = ctx.clock.now();
  const next = buildCalendar(ctx).find((e) => e.at > now && e.impact === 3);
  return buildGoldDrivers(
    {
      now: new Date(now),
      fedTarget: s.macro.fedTarget,
      fedProjection: s.macro.fedProjection,
      dollar: s.macro.dollar,
      realYield: s.macro.realYield.length ? s.macro.realYield : null,
      goldDaily: toDated(s.daily.gold),
      nextEvent: next ? { short: next.short, startsAt: next.startsAt } : null,
    },
    ctx.cfg.model.drivers,
  );
}

export function currentRegime(ctx: Ctx, metal: 'gold' | 'silver' = 'gold'): Regime {
  return classifyRegime(ctx.store.get().daily[metal].map((b) => b.close), ctx.cfg.model.regime);
}

/** تذبذب سنوي: مزيج المحقق (20 يوماً) ومؤشر GVZ. */
export function currentSigma(ctx: Ctx): number {
  const s = ctx.store.get();
  const rv = realizedVol(s.daily.gold.map((b) => b.close), ctx.cfg.model.regime.window);
  const gvz = s.macro.gvz[s.macro.gvz.length - 1]?.value;
  return blendVol(rv, gvz !== undefined ? gvz / 100 : null, ctx.cfg.model.forecast.volBlend);
}

export interface BacktestSignal extends SignalRecord {
  kind: string;
  score: number;
}

const cache = new WeakMap<object, { version: number; result: BacktestSignal[] }>();

/**
 * يطبّق قواعد الإشارات يوماً بيوم على التاريخ المتاح دون النظر إلى المستقبل:
 * كل يوم يرى فقط البيانات حتى إغلاقه. إشارة واحدة مفتوحة لكل معدن.
 */
export function backtest(ctx: Ctx): BacktestSignal[] {
  const hit = cache.get(ctx.store);
  if (hit && hit.version === ctx.store.version) return hit.result;
  const s = ctx.store.get();
  const p = ctx.cfg.model.signals;
  const warm = ctx.cfg.app.trackRecord.backtestWarmupDays;
  const decisions = buildCalendar(ctx).filter((e) => e.type === 'fomc').map((e) => e.at);
  const allFomc = [...new Set([...decisions, ...s.fomc.map((m) => etToUtc(m.decision, ctx.cfg.events.fomc.decisionTimeET).getTime())])];
  const launch = ctx.cfg.app.launchDate;
  const out: BacktestSignal[] = [];

  for (const asset of ['gold', 'silver'] as const) {
    const bars = s.daily[asset];
    const dated = toDated(bars);
    let open: { sig: BacktestSignal; idx: number } | null = null;
    for (let i = warm; i < bars.length; i++) {
      const date = bars[i]!.date;
      if (open) {
        const r = evaluateExit(open.sig, bars.slice(open.idx + 1, i + 1), p.holdDays, p.costBps);
        if (r) {
          Object.assign(open.sig, { exitAt: r.exitAt, exitPrice: r.exitPrice, returnPct: r.returnPct, exitReason: r.exitReason });
          open = null;
        }
        continue;
      }
      const closeAt = Date.parse(date + 'T21:00:00Z');
      const window = bars.slice(0, i + 1);
      const closes = window.map((b) => b.close);
      const di = upto(s.macro.dollar, date);
      const ri = upto(s.macro.realYield, date);
      const drivers = buildGoldDrivers(
        {
          now: new Date(closeAt),
          fedTarget: s.macro.fedTarget.filter((f) => f.date <= date),
          fedProjection: null,
          dollar: s.macro.dollar.slice(Math.max(0, di + 1 - 450), di + 1),
          realYield: ri >= 0 ? s.macro.realYield.slice(Math.max(0, ri + 1 - 60), ri + 1) : null,
          goldDaily: dated.slice(Math.max(0, i + 1 - 70), i + 1),
          nextEvent: null,
        },
        ctx.cfg.model.drivers,
      );
      let num = 0;
      let den = 0;
      for (const d of drivers) {
        const w = d.weight * (d.horizon.week ?? 1);
        num += d.dir * w;
        den += w;
      }
      const score = den ? num / den : 0;
      const regime = classifyRegime(closes, ctx.cfg.model.regime);
      const levels = computeLevels(window, closes[closes.length - 1]!, ctx.cfg.app.levels[asset]);
      const soon = allFomc.find((t) => t > closeAt && t - closeAt <= 1.5 * DAY);
      const d = decideSignal({ asset, bars: window, score, regime, levels, eventSoon: soon ? { short: 'قرار الفيدرالي' } : null }, p);
      if (!d) continue;
      const sig: BacktestSignal = {
        id: `bt-${asset}-${date}`,
        asset,
        side: d.side,
        issuedAt: new Date(closeAt).toISOString(),
        price: d.price,
        stop: d.stop,
        target: d.target,
        regime: regime.kind,
        title: d.title,
        source: date < launch ? 'backtest' : 'live',
        kind: d.kind,
        score,
        exitAt: null,
        exitPrice: null,
        returnPct: null,
        exitReason: null,
      };
      out.push(sig);
      open = { sig, idx: i };
    }
  }
  out.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt));
  cache.set(ctx.store, { version: ctx.store.version, result: out });
  return out;
}
