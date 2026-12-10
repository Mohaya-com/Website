/** سجل الأداء: تقييم الإشارات ومقاييسها. */
import type { Bar } from './levels';
import type { RegimeKind } from './regime';

export type Side = 'buy' | 'sell';

export interface SignalRecord {
  id: string;
  asset: 'gold' | 'silver';
  side: Side;
  issuedAt: string;
  price: number;
  stop: number;
  target: number;
  regime: RegimeKind;
  title: string;
  source: 'live' | 'backtest';
  exitAt?: string | null;
  exitPrice?: number | null;
  returnPct?: number | null;
  exitReason?: 'target' | 'stop' | 'time' | null;
}

/**
 * يقيّم إشارة على الشموع التالية لها: الوقف أولاً (تحفّظاً)، ثم الهدف، ثم الخروج عند إغلاق اليوم holdDays.
 * يعيد null إن لم تكتمل المدة ولم يُضرب وقف أو هدف.
 */
export function evaluateExit(sig: Pick<SignalRecord, 'side' | 'price' | 'stop' | 'target'>, after: Bar[], holdDays: number, costBps: number) {
  const ret = (exit: number) => (sig.side === 'buy' ? exit / sig.price - 1 : (sig.price - exit) / sig.price) * 100 - costBps / 100;
  for (let i = 0; i < Math.min(after.length, holdDays); i++) {
    const b = after[i]!;
    const hitStop = sig.side === 'buy' ? b.low <= sig.stop : b.high >= sig.stop;
    const hitTarget = sig.side === 'buy' ? b.high >= sig.target : b.low <= sig.target;
    if (hitStop) return { exitAt: b.date, exitPrice: sig.stop, returnPct: ret(sig.stop), exitReason: 'stop' as const };
    if (hitTarget) return { exitAt: b.date, exitPrice: sig.target, returnPct: ret(sig.target), exitReason: 'target' as const };
  }
  if (after.length >= holdDays) {
    const b = after[holdDays - 1]!;
    return { exitAt: b.date, exitPrice: b.close, returnPct: ret(b.close), exitReason: 'time' as const };
  }
  return null;
}

/** منحنى العائد التراكمي (%) بدءاً من الصفر. */
export function equityCurve(returnsPct: number[]): number[] {
  const out = [0];
  let eq = 1;
  for (const r of returnsPct) {
    eq *= 1 + r / 100;
    out.push((eq - 1) * 100);
  }
  return out;
}

/** أقصى تراجع من القمة إلى القاع (%)، رقم سالب. */
export function maxDrawdown(curvePct: number[]): number {
  let peak = -Infinity;
  let dd = 0;
  for (const c of curvePct) {
    const eq = 1 + c / 100;
    peak = Math.max(peak, eq);
    dd = Math.min(dd, (eq / peak - 1) * 100);
  }
  return dd;
}

export function trackMetrics(returnsPct: number[]) {
  const n = returnsPct.length;
  const wins = returnsPct.filter((r) => r > 0);
  const losses = returnsPct.filter((r) => r <= 0);
  const gain = wins.reduce((a, b) => a + b, 0);
  const loss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const curve = equityCurve(returnsPct);
  return {
    n,
    hit: n ? Math.round((wins.length / n) * 100) : 0,
    pf: loss === 0 ? (gain > 0 ? Infinity : 0) : gain / loss,
    maxDD: maxDrawdown(curve),
    total: curve[curve.length - 1] ?? 0,
    curve,
  };
}

/** عائد الشراء والاحتفاظ كمنحنى (%) من سلسلة أسعار. */
export function buyHoldCurve(prices: number[]): number[] {
  if (!prices.length) return [0];
  return prices.map((p) => (p / prices[0]! - 1) * 100);
}

export function regimeHitRates(signals: SignalRecord[]): Record<RegimeKind, number | null> {
  const out: Record<RegimeKind, number | null> = { up: null, down: null, range: null };
  for (const k of ['up', 'down', 'range'] as const) {
    const done = signals.filter((s) => s.regime === k && s.returnPct !== null && s.returnPct !== undefined);
    out[k] = done.length ? Math.round((done.filter((s) => (s.returnPct ?? 0) > 0).length / done.length) * 100) : null;
  }
  return out;
}
