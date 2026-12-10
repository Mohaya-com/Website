/** حالة السوق: اتجاه صاعد، هابط، أو تذبذب عرضي. */
import { logReturns, median, stdev } from './stats';

export type RegimeKind = 'up' | 'down' | 'range';

export interface Regime {
  kind: RegimeKind;
  er: number;
  volAnnual: number;
  shock: boolean;
  label: string;
}

export interface RegimeParams {
  window: number;
  trendEr: number;
  shockMultiple: number;
  shockLookback: number;
}

export const REGIME_LABELS: Record<RegimeKind, string> = {
  up: 'اتجاه صاعد',
  down: 'اتجاه هابط',
  range: 'تذبذب',
};

/** نسبة الكفاءة (Kaufman): صافي الحركة ÷ مجموع الحركات. قريبة من 1 = اتجاه واضح. */
export function efficiencyRatio(closes: number[], n: number): number {
  const xs = closes.slice(-(n + 1));
  if (xs.length < 3) return 0;
  let path = 0;
  for (let i = 1; i < xs.length; i++) path += Math.abs(xs[i]! - xs[i - 1]!);
  return path === 0 ? 0 : Math.abs(xs[xs.length - 1]! - xs[0]!) / path;
}

/** التذبذب السنوي المحقق من العوائد اللوغاريتمية. */
export function realizedVol(closes: number[], n: number, periodsPerYear = 252): number {
  const r = logReturns(closes.slice(-(n + 1)));
  const s = stdev(r);
  return Number.isFinite(s) ? s * Math.sqrt(periodsPerYear) : NaN;
}

export function classifyRegime(closes: number[], p: RegimeParams): Regime {
  const er = efficiencyRatio(closes, p.window);
  const volAnnual = realizedVol(closes, p.window);
  const r = logReturns(closes.slice(-(p.shockLookback + 1))).map(Math.abs);
  const last = r[r.length - 1] ?? 0;
  const med = median(r.slice(0, -1));
  const shock = Number.isFinite(med) && med > 0 && last > p.shockMultiple * med;
  const xs = closes.slice(-(p.window + 1));
  const net = xs.length > 1 ? xs[xs.length - 1]! - xs[0]! : 0;
  // صدمة حادة في آخر جلسة تعني تذبذباً حتى لو بدا الاتجاه واضحاً
  const kind: RegimeKind = er >= p.trendEr && !shock ? (net >= 0 ? 'up' : 'down') : 'range';
  return { kind, er, volAnnual, shock, label: REGIME_LABELS[kind] };
}

/** ملاحظة حالة السوق تحت العنوان. */
export function regimeNote(kind: RegimeKind): string {
  return kind === 'range'
    ? 'إشارات الاتجاه أقل موثوقية الآن، وإشارات الارتداد من الدعم أقوى'
    : 'إشارات الاتجاه أكثر موثوقية الآن من إشارات الارتداد';
}
