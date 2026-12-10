/** قواعد الإشارات الآلية (تحليل لأغراض المعلومات، وليست توصية): اتجاه، ارتداد من دعم/مقاومة، أو تموضع قبل حدث. */
import type { Bar, Level } from './levels';
import type { Regime } from './regime';
import type { Side } from './trackRecord';

export interface SignalParams {
  enterScore: number;
  holdDays: number;
  stopAtr: number;
  targetAtr: number;
  costBps: number;
  supportBouncePct: number;
}

export type SignalKind = 'trend' | 'support' | 'resistance' | 'event';

export interface SignalDecision {
  side: Side;
  kind: SignalKind;
  title: string;
  price: number;
  stop: number;
  target: number;
}

/** متوسط المدى الحقيقي. */
export function atr(bars: Bar[], n = 14): number | null {
  if (bars.length < n + 1) return null;
  let sum = 0;
  for (let i = bars.length - n; i < bars.length; i++) {
    const b = bars[i]!;
    const pc = bars[i - 1]!.close;
    sum += Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
  }
  return sum / n;
}

const ASSET = { gold: 'الذهب', silver: 'الفضة' } as const;

export function decideSignal(
  input: { asset: 'gold' | 'silver'; bars: Bar[]; score: number; regime: Regime; levels: Level[]; eventSoon: { short: string } | null },
  p: SignalParams,
): SignalDecision | null {
  const last = input.bars[input.bars.length - 1];
  const a = atr(input.bars);
  if (!last || a === null) return null;
  const price = last.close;
  const name = ASSET[input.asset];
  const mk = (side: Side, kind: SignalKind, title: string): SignalDecision => ({
    side,
    kind,
    title,
    price,
    stop: side === 'buy' ? price - p.stopAtr * a : price + p.stopAtr * a,
    target: side === 'buy' ? price + p.targetAtr * a : price - p.targetAtr * a,
  });
  const s = input.score;
  if (input.eventSoon && Math.abs(s) >= p.enterScore) {
    return mk(s > 0 ? 'buy' : 'sell', 'event', `${s > 0 ? 'شراء' : 'بيع'} ${name} قبل ${input.eventSoon.short}`);
  }
  if (input.regime.kind !== 'range' && Math.abs(s) >= p.enterScore && Math.sign(s) === (input.regime.kind === 'up' ? 1 : -1)) {
    return mk(s > 0 ? 'buy' : 'sell', 'trend', `${s > 0 ? 'شراء' : 'بيع'} ${name} مع الاتجاه`);
  }
  if (input.regime.kind === 'range') {
    const sup = input.levels.filter((l) => l.kind === 'support' && l.price < price).sort((x, y) => y.price - x.price)[0];
    const res = input.levels.filter((l) => l.kind === 'resistance' && l.price > price).sort((x, y) => x.price - y.price)[0];
    if (sup && (price - sup.price) / price <= p.supportBouncePct / 100 && s > -p.enterScore) return mk('buy', 'support', `شراء ${name} من الدعم`);
    if (res && (res.price - price) / price <= p.supportBouncePct / 100 && s < p.enterScore) return mk('sell', 'resistance', `بيع ${name} عند المقاومة`);
  }
  return null;
}

/** وصف نتيجة الإشارة كما في سجل الأداء. */
export function exitText(reason: 'target' | 'stop' | 'time' | null | undefined, holdDays: number): string {
  if (reason === 'target') return 'خرج عند الهدف';
  if (reason === 'stop') return 'ضرب وقف الخسارة';
  if (reason === 'time') return `خرج بعد ${holdDays} أيام`;
  return 'مفتوحة';
}
