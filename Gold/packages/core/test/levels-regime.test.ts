import { describe, expect, it } from 'vitest';
import { clusterPrices, computeLevels, findPivots, nearestLevels, classifyRegime, efficiencyRatio, type Bar } from '../src';
import { levelParams, model } from './config';

/** سلسلة تتذبذب بين 3650 و3800 ثلاث مرات ثم تستقر عند 3724. */
function rangeBars(): Bar[] {
  const closes: number[] = [];
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i <= 10; i++) closes.push(3650 + (150 * i) / 10);
    for (let i = 9; i >= 1; i--) closes.push(3650 + (150 * i) / 10);
  }
  closes.push(3660, 3690, 3710, 3724);
  return closes.map((c, i) => ({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, high: c + 4, low: c - 4, close: c }));
}

describe('الدعم والمقاومة', () => {
  it('يجد القمم والقيعان المحلية', () => {
    const { highs, lows } = findPivots(rangeBars(), 3);
    expect(highs.length).toBeGreaterThanOrEqual(3);
    expect(lows.length).toBeGreaterThanOrEqual(2);
  });
  it('يجمع الأسعار المتقاربة', () => {
    expect(clusterPrices([3800, 3803, 3798, 3650], 0.9)).toEqual([
      { price: 3650, touches: 1 },
      { price: (3798 + 3800 + 3803) / 3, touches: 3 },
    ]);
  });
  it('مقاومة 3800 قوية ودعم 3650 رئيسي في نطاق مكرر', () => {
    const lv = computeLevels(rangeBars(), 3724, levelParams.gold);
    const near = nearestLevels(lv);
    expect(near.resistance?.price).toBe(3800);
    expect(near.resistance?.label).toBe('مقاومة قوية');
    expect(near.support?.price).toBe(3650);
    expect(near.support?.label).toBe('دعم رئيسي');
    // الترتيب: المقاومات من الأعلى ثم الدعوم من الأقرب
    const prices = lv.map((l) => l.price);
    expect([...prices].sort((a, b) => b - a)).toEqual(prices);
    expect(lv.filter((l) => l.kind === 'resistance')).toHaveLength(2);
    expect(lv.filter((l) => l.kind === 'support')).toHaveLength(3);
  });
  it('يكمل بأرقام دائرية عند غياب القمم', () => {
    const flat: Bar[] = Array.from({ length: 30 }, (_, i) => ({ date: String(i), high: 101 + i * 0.5, low: 99 + i * 0.5, close: 100 + i * 0.5 }));
    const lv = computeLevels(flat, 114.5, { ...levelParams.gold, step: 1, roundStep: 5, minGapPct: 0.4 });
    expect(lv.some((l) => l.touches === 0 && l.price % 5 === 0)).toBe(true);
  });
  it('لا مستويات بلا بيانات', () => {
    expect(computeLevels([], 3724, levelParams.gold)).toEqual([]);
  });
});

describe('حالة السوق', () => {
  it('نسبة الكفاءة: 1 لاتجاه مستقيم وقريبة من 0 للتذبذب', () => {
    expect(efficiencyRatio([1, 2, 3, 4, 5], 4)).toBe(1);
    expect(efficiencyRatio([1, 2, 1, 2, 1], 4)).toBe(0);
  });
  it('اتجاه صاعد، وتذبذب، وصدمة', () => {
    const up = Array.from({ length: 70 }, (_, i) => 3000 + i * 10 + (i % 2) * 3);
    expect(classifyRegime(up, model.regime).kind).toBe('up');
    const range = Array.from({ length: 70 }, (_, i) => 3700 + (i % 2 ? 20 : -20));
    expect(classifyRegime(range, model.regime).kind).toBe('range');
    const shock = [...up.slice(0, -1), up[up.length - 2]! - 300];
    const r = classifyRegime(shock, model.regime);
    expect(r.shock).toBe(true);
    expect(r.kind).toBe('range');
    expect(r.label).toBe('تذبذب');
  });
});
