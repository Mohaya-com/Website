/** نطاقات التنبؤ والمؤشر ودرجة الثقة. */
import { clamp } from './stats';
import type { RegimeKind } from './regime';

export type HorizonKey = 'week' | 'month' | 'q';

export interface HorizonDef {
  key: HorizonKey;
  name: string;
  days: number;
}

export interface DriverSignal {
  id: string;
  title: string;
  dir: -1 | 0 | 1;
  weight: number;
  why: string;
  horizon: Record<HorizonKey, number>;
}

export interface ForecastParams {
  horizons: HorizonDef[];
  beta: number;
  tradingDays: number;
  volBlend: { realized: number; implied: number };
  confidence: { base: number; scoreGain: number; horizonDecay: number; rangePenalty: number; min: number; max: number };
  labels: { max: number; label: string }[];
}

/** درجة الاتجاه من −1 (بيع قوي) إلى +1 (شراء قوي): متوسط اتجاهات العوامل موزوناً بأوزانها في هذا الأفق. */
export function aggregateScore(drivers: DriverSignal[], horizon: HorizonKey): number {
  let num = 0;
  let den = 0;
  for (const d of drivers) {
    const w = d.weight * (d.horizon[horizon] ?? 1);
    num += d.dir * w;
    den += w;
  }
  return den === 0 ? 0 : clamp(num / den, -1, 1);
}

/** تذبذب سنوي ممزوج من المحقق والضمني (مؤشر GVZ). */
export function blendVol(realized: number, implied: number | null, blend: ForecastParams['volBlend']): number {
  if (implied === null || !Number.isFinite(implied)) return realized;
  if (!Number.isFinite(realized)) return implied;
  const t = blend.realized + blend.implied;
  return (realized * blend.realized + implied * blend.implied) / t;
}

export interface Bands {
  median: number;
  lo50: number;
  hi50: number;
  lo80: number;
  hi80: number;
}

/** نطاقات لوغاريتمية-طبيعية حول وسيط مائل بدرجة الاتجاه. */
export function forecastBands(last: number, sigmaAnnual: number, days: number, score: number, p: Pick<ForecastParams, 'beta' | 'tradingDays'>): Bands {
  const s = sigmaAnnual * Math.sqrt(days / p.tradingDays);
  const median = last * Math.exp(score * p.beta * s);
  const q = (z: number) => median * Math.exp(z * s);
  return { median, lo50: q(-0.6745), hi50: q(0.6745), lo80: q(-1.2816), hi80: q(1.2816) };
}

export function signalLabel(score: number, labels: ForecastParams['labels']): string {
  for (const l of labels) if (score <= l.max) return l.label;
  return labels[labels.length - 1]?.label ?? '';
}

/** القطاع النشط في المؤشر النصف دائري (0..4). */
export function gaugeSegment(score: number): number {
  return Math.min(4, Math.max(0, Math.floor(((score + 1) / 2) * 5)));
}

export const GAUGE_COLORS = ['#E87A4C', '#F0B48A', '#D9D2C3', '#9EDFC0', '#4FBF8E'] as const;

/** درجة الثقة: ترتفع مع قوة الدرجة وتنخفض مع طول الأفق وفي التذبذب العرضي. */
export function forecastConfidence(score: number, days: number, regime: RegimeKind, c: ForecastParams['confidence']): number {
  const horizon = Math.max(0.4, 1 - c.horizonDecay * Math.log(days / 5));
  const regimeK = regime === 'range' ? c.rangePenalty : 1;
  return Math.round(clamp((c.base + c.scoreGain * Math.abs(score)) * horizon * regimeK, c.min, c.max));
}

export interface HorizonForecast extends Bands {
  key: HorizonKey;
  name: string;
  days: number;
  score: number;
  confidence: number;
  label: string;
}

export function buildForecast(last: number, sigmaAnnual: number, drivers: DriverSignal[], regime: RegimeKind, p: ForecastParams): HorizonForecast[] {
  return p.horizons.map((h) => {
    const score = aggregateScore(drivers, h.key);
    return {
      key: h.key,
      name: h.name,
      days: h.days,
      score,
      confidence: forecastConfidence(score, h.days, regime, p.confidence),
      label: signalLabel(score, p.labels),
      ...forecastBands(last, sigmaAnnual, h.days, score, p),
    };
  });
}
