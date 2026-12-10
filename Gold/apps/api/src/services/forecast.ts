/** التنبؤ: نطاقات أسبوع/شهر/3 أشهر، مؤشر الاتجاه، العوامل، وحالة السوق. */
import { buildForecast, regimeNote, type ForecastDTO } from '@meyar/core';
import type { Ctx } from '../context';
import { HttpError } from './devices';
import { meta } from './meta';
import { currentDrivers, currentRegime, currentSigma } from './model';
import { historyView } from './prices';
import { trackSummary } from './track';

export function forecastView(ctx: Ctx): ForecastDTO {
  const last = ctx.store.get().spot.gold?.price;
  const hist = historyView(ctx, 'gold', 'month');
  if (!last || !hist) throw new HttpError(503, 'بيانات الذهب غير متاحة بعد');
  const regime = currentRegime(ctx);
  const drivers = currentDrivers(ctx);
  const horizons = buildForecast(last, currentSigma(ctx), drivers, regime.kind, ctx.cfg.model.forecast);
  return {
    meta: meta(ctx, ['spot', 'metalsHistory', 'macro', 'fomc']),
    last,
    hist: hist.values,
    regime: { kind: regime.kind, label: regime.label, note: regimeNote(regime.kind) },
    horizons: horizons.map((h) => ({ ...h, expPct: (h.median / last - 1) * 100 })),
    drivers: drivers.slice(0, ctx.cfg.model.drivers.maxShown).map((d) => ({ id: d.id, title: d.title, dir: d.dir, weight: d.weight, why: d.why })),
    track: trackSummary(ctx, 'y'),
    updatedAt: new Date(ctx.clock.now()).toISOString(),
  };
}
