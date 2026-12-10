/** مستويات الدعم والمقاومة من القمم والقيعان المحلية. */

export interface Bar {
  date: string;
  open?: number;
  high: number;
  low: number;
  close: number;
}

export type LevelKind = 'resistance' | 'support';

export interface Level {
  price: number;
  kind: LevelKind;
  strength: 1 | 2 | 3;
  touches: number;
  label: string;
}

export interface LevelParams {
  step: number;
  roundStep: number;
  tolPct: number;
  lookbackDays: number;
  pivotWindow: number;
  minGapPct: number;
}

/** قمم وقيعان محلية: قمة إذا كانت أعلى من k شمعة قبلها وبعدها. */
export function findPivots(bars: Bar[], k: number): { highs: number[]; lows: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = k; i < bars.length - k; i++) {
    const b = bars[i]!;
    let isHigh = true;
    let isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (bars[j]!.high >= b.high) isHigh = false;
      if (bars[j]!.low <= b.low) isLow = false;
    }
    if (isHigh) highs.push(b.high);
    if (isLow) lows.push(b.low);
  }
  return { highs, lows };
}

/** يجمع الأسعار المتقاربة (ضمن tolPct) في مستوى واحد. */
export function clusterPrices(prices: number[], tolPct: number): { price: number; touches: number }[] {
  const sorted = [...prices].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const p of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && (p - last[0]!) / last[0]! <= tolPct / 100) last.push(p);
    else clusters.push([p]);
  }
  return clusters.map((c) => ({ price: c.reduce((a, b) => a + b, 0) / c.length, touches: c.length }));
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

const labelOf = (kind: LevelKind, strength: number) =>
  kind === 'resistance' ? (strength >= 3 ? 'مقاومة قوية' : 'مقاومة') : strength >= 3 ? 'دعم رئيسي' : 'دعم';

/**
 * يحسب أقرب مستويات المقاومة فوق السعر والدعم تحته.
 * القوة: 3 لمستوى لمسه السعر 3 مرات أو أكثر أو كان أعلى/أدنى نقطة في الفترة، 2 لمرتين، 1 لمرة.
 * إن لم تكفِ القمم والقيعان، تُكمَّل بأرقام دائرية (roundStep) بقوة 1.
 */
export function computeLevels(bars: Bar[], current: number, p: LevelParams, maxAbove = 2, maxBelow = 3): Level[] {
  const window = bars.slice(-p.lookbackDays);
  if (!window.length || !Number.isFinite(current)) return [];
  const { highs, lows } = findPivots(window, p.pivotWindow);
  const periodHigh = Math.max(...window.map((b) => b.high));
  const periodLow = Math.min(...window.map((b) => b.low));
  const minGap = (current * p.minGapPct) / 100;

  const candidates = clusterPrices([...highs, ...lows], p.tolPct).map((c) => ({ ...c, price: roundTo(c.price, p.step) }));
  const strengthOf = (price: number, touches: number): 1 | 2 | 3 => {
    const extreme = Math.abs(price - periodHigh) / periodHigh <= p.tolPct / 100 || Math.abs(price - periodLow) / periodLow <= p.tolPct / 100;
    if (touches >= 3 || extreme) return 3;
    return touches >= 2 ? 2 : 1;
  };

  const pick = (kind: LevelKind, max: number): Level[] => {
    const side = candidates
      .filter((c) => (kind === 'resistance' ? c.price > current + minGap : c.price < current - minGap))
      .sort((a, b) => (kind === 'resistance' ? a.price - b.price : b.price - a.price));
    const out: Level[] = [];
    for (const c of side) {
      if (out.some((o) => Math.abs(o.price - c.price) < minGap)) continue;
      const strength = strengthOf(c.price, c.touches);
      out.push({ price: c.price, kind, strength, touches: c.touches, label: labelOf(kind, strength) });
      if (out.length === max) break;
    }
    // تكملة بأرقام دائرية أبعد من آخر مستوى حقيقي، كي لا يحل رقم دائري ضعيف محل الدعم أو المقاومة الأقرب
    const farthest = out[out.length - 1]?.price;
    const from = kind === 'resistance' ? Math.max(current + minGap, farthest !== undefined ? farthest + minGap : -Infinity) : Math.min(current - minGap, farthest !== undefined ? farthest - minGap : Infinity);
    let r = kind === 'resistance' ? Math.ceil(from / p.roundStep) * p.roundStep : Math.floor(from / p.roundStep) * p.roundStep;
    let guard = 0;
    while (out.length < max && guard++ < 50) {
      if (!out.some((o) => Math.abs(o.price - r) < minGap)) out.push({ price: r, kind, strength: 1, touches: 0, label: labelOf(kind, 1) });
      r += kind === 'resistance' ? p.roundStep : -p.roundStep;
    }
    return out.sort((a, b) => (kind === 'resistance' ? a.price - b.price : b.price - a.price));
  };

  return [...pick('resistance', maxAbove).reverse(), ...pick('support', maxBelow)];
}

/** أقرب مقاومة وأقرب دعم (للرسم في الشاشة الرئيسية). */
export function nearestLevels(levels: Level[]): { resistance: Level | null; support: Level | null } {
  const res = levels.filter((l) => l.kind === 'resistance').sort((a, b) => a.price - b.price)[0] ?? null;
  const sup = levels.filter((l) => l.kind === 'support').sort((a, b) => b.price - a.price)[0] ?? null;
  return { resistance: res, support: sup };
}
