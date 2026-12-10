import { describe, expect, it } from 'vitest';
import { aggregateScore, blendVol, buildForecast, buildGoldDrivers, forecastBands, gaugeSegment, signalLabel, lastFedChange, moveCountPhrase, type DriverSignal, type DatedValue } from '../src';
import { driverParams, forecastParams } from './config';

const drv = (dir: -1 | 0 | 1, weight: number, horizon = { week: 1, month: 1, q: 1 }): DriverSignal => ({ id: String(Math.random()), title: '', why: '', dir, weight, horizon });

describe('درجة التنبؤ', () => {
  it('متوسط موزون للاتجاهات بين −1 و+1', () => {
    expect(aggregateScore([drv(-1, 90), drv(1, 30)], 'week')).toBeCloseTo(-0.5);
    expect(aggregateScore([], 'week')).toBe(0);
    expect(aggregateScore([drv(1, 10, { week: 0, month: 1, q: 1 }), drv(-1, 10)], 'week')).toBe(-1);
  });
  it('تسميات الإشارة من ملف الإعداد', () => {
    expect(signalLabel(-0.25, forecastParams.labels)).toBe('محايد يميل للبيع');
    expect(signalLabel(-0.45, forecastParams.labels)).toBe('يميل للبيع');
    expect(signalLabel(0.05, forecastParams.labels)).toBe('محايد');
    expect(signalLabel(1, forecastParams.labels)).toBe('شراء قوي');
  });
  it('قطاع المؤشر يطابق معادلة التصميم', () => {
    for (const s of [-1, -0.45, -0.25, 0, 0.05, 0.39, 0.6, 1]) {
      expect(gaugeSegment(s)).toBe(Math.min(4, Math.max(0, Math.floor(((s + 1) / 2) * 5))));
    }
  });
});

describe('نطاقات التنبؤ', () => {
  it('النطاق 80% يحيط بالنطاق 50% ويتسع مع الأفق', () => {
    const w = forecastBands(3724, 0.18, 5, 0, forecastParams);
    const q = forecastBands(3724, 0.18, 63, 0, forecastParams);
    expect(w.lo80).toBeLessThan(w.lo50);
    expect(w.hi80).toBeGreaterThan(w.hi50);
    expect(w.median).toBeCloseTo(3724, 6);
    expect(q.hi80 - q.lo80).toBeGreaterThan(w.hi80 - w.lo80);
  });
  it('الدرجة السالبة تميل بالوسيط للأسفل', () => {
    expect(forecastBands(3724, 0.18, 21, -0.5, forecastParams).median).toBeLessThan(3724);
    expect(forecastBands(3724, 0.18, 21, 0.5, forecastParams).median).toBeGreaterThan(3724);
  });
  it('مزج التذبذب المحقق والضمني', () => {
    expect(blendVol(0.2, 0.3, { realized: 0.5, implied: 0.5 })).toBeCloseTo(0.25);
    expect(blendVol(0.2, null, { realized: 0.5, implied: 0.5 })).toBe(0.2);
  });
  it('الثقة أقل للأفق الأطول وفي التذبذب', () => {
    const drivers = [drv(-1, 90), drv(-1, 60), drv(1, 40)];
    const trend = buildForecast(3724, 0.18, drivers, 'down', forecastParams);
    const range = buildForecast(3724, 0.18, drivers, 'range', forecastParams);
    expect(trend.map((h) => h.key)).toEqual(['week', 'month', 'q']);
    expect(trend[0]!.confidence).toBeGreaterThan(trend[2]!.confidence);
    expect(range[0]!.confidence).toBeLessThan(trend[0]!.confidence);
    for (const h of trend) expect(h.confidence).toBeGreaterThanOrEqual(forecastParams.confidence.min);
  });
});

describe('عوامل الذهب', () => {
  const series = (n: number, f: (i: number) => number, start = Date.UTC(2025, 0, 1)): DatedValue[] =>
    Array.from({ length: n }, (_, i) => ({ date: new Date(start + i * 86400000).toISOString().slice(0, 10), value: f(i) }));
  const fed = [
    { date: '2026-06-01', lower: 3.75, upper: 4.0 },
    { date: '2026-12-09', lower: 4.0, upper: 4.25 },
  ];
  it('آخر تغيير في الفائدة وعبارات العدد', () => {
    expect(lastFedChange(fed)?.date).toBe('2026-12-09');
    expect(moveCountPhrase(2, true)).toBe('لرفعتين إضافيتين');
  });
  it('رفع الفائدة وتوقع رفعتين وقوة الدولار تضغط على الذهب', () => {
    const d = buildGoldDrivers(
      {
        now: new Date('2026-12-10T00:00:00Z'),
        fedTarget: fed,
        fedProjection: { year: 2027, median: 4.625 },
        dollar: series(420, (i) => 100 + i * 0.02),
        realYield: series(60, (i) => 1.8 + i * 0.005),
        goldDaily: series(60, (i) => 3900 - i * 3),
        nextEvent: { short: 'CPI', startsAt: '2026-12-10T13:30:00Z' },
      },
      driverParams,
    );
    const byId = Object.fromEntries(d.map((x) => [x.id, x]));
    expect(byId.fedMove?.title).toBe('رفع الفائدة إلى 4.00–4.25%');
    expect(byId.fedMove?.dir).toBe(-1);
    expect(byId.fedPath?.title).toBe('إشارة لرفعتين إضافيتين في 2027');
    expect(byId.dollar?.dir).toBe(-1);
    expect(d.length).toBeLessThanOrEqual(driverParams.maxShown);
    // مرتبة حسب الوزن
    expect(d.map((x) => x.weight)).toEqual([...d.map((x) => x.weight)].sort((a, b) => b - a));
    expect(aggregateScore(d, 'week')).toBeLessThan(0);
  });
});
