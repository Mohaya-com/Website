/** منطق التنبيهات السعرية. */
import type { Metal } from './metals';

export type AlertDirection = 'up' | 'down';

/** هل عبر السعر الهدف بين القراءة السابقة والحالية؟ */
export function hasCrossed(dir: AlertDirection, target: number, prev: number | null, curr: number): boolean {
  if (dir === 'up') return curr >= target && (prev === null || prev < target);
  return curr <= target && (prev === null || prev > target);
}

/** هدف سريع (±%) بالدقة المناسبة لكل معدن. */
export function quickTarget(base: number, pctMove: number, metal: Metal): number {
  const v = base * (1 + pctMove / 100);
  return metal === 'gold' ? Math.round(v) : Math.round(v * 100) / 100;
}

export function distancePct(target: number, current: number): number {
  return ((target - current) / current) * 100;
}

/** الاتجاه الطبيعي لتنبيه جديد: فوق إن كان الهدف أعلى من السعر الحالي. */
export function naturalDirection(target: number, current: number): AlertDirection {
  return target >= current ? 'up' : 'down';
}

/** حركة حادة: أكبر تغير بين آخر سعر وأي سعر داخل النافذة الزمنية. */
export function spikeMove(points: { ts: number; price: number }[], windowMs: number, thresholdPct: number): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1]!;
  const inWin = points.filter((p) => last.ts - p.ts <= windowMs);
  let best = 0;
  for (const p of inWin) {
    const ch = ((last.price - p.price) / p.price) * 100;
    if (Math.abs(ch) > Math.abs(best)) best = ch;
  }
  return Math.abs(best) >= thresholdPct ? best : null;
}
