import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WidgetsDTO } from '@meyar/core';
import { getJson, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

describe('الودجت', () => {
  it('السعر وتغيره وخطه الصغير وأقرب دعم ومقاومة لكل معدن', async () => {
    const v = await getJson<WidgetsDTO>(t.app, '/api/widgets');
    expect(v.meta.mode).toBe('fixture');
    expect(v.gold).toMatchObject({ metal: 'gold', price: 3724, prevClose: 3786, support: 3520, resistance: 3800 });
    expect(v.gold!.changePct!).toBeCloseTo(-1.64, 2);
    const day = t.ctx.cfg.app.chart.timeframes[t.ctx.cfg.app.widgets.sparkTimeframe]!;
    expect(v.gold!.spark).toHaveLength(day.points);
    expect(v.gold!.spark.at(-1)).toBe(3724);
    expect(Math.max(...v.gold!.spark)).toBeGreaterThan(3724);
    expect(v.silver).toMatchObject({ metal: 'silver', price: 45.06, support: 41.25, resistance: 48.5 });
    expect(v.silver!.changePct!).toBeCloseTo(-1.16, 2);
    expect(v.nearEventHours).toBe(t.ctx.cfg.app.widgets.nearEventHours);
  });

  it('الحدث القادم: أقرب حدث عالي التأثير بوقته في الرياض وقيمه المتوقعة من الإعداد', async () => {
    const v = await getJson<WidgetsDTO>(t.app, '/api/widgets');
    expect(v.event).toEqual({
      id: 'cpi-2026-12-10',
      short: 'مؤشر أسعار المستهلك CPI',
      label: 'بيانات التضخم CPI',
      tag: 'CPI',
      impact: 3,
      startsAt: '2026-12-10T13:30:00.000Z',
      time: '16:30',
      expected: [
        { label: 'العام المتوقع', value: '−0.1%' },
        { label: 'الأساسي المتوقع', value: '+0.3%' },
      ],
      primary: '+0.3%',
    });
  });

  it('بعد صدور التضخم ينتقل إلى قرار الفيدرالي التالي، ويتخطى المحضر متوسط التأثير', async () => {
    t.clock.set('2026-12-10T14:00:00Z');
    try {
      const v = await getJson<WidgetsDTO>(t.app, '/api/widgets');
      expect(v.event).toMatchObject({ id: 'fomc-2027-01-27', label: 'قرار الفيدرالي', tag: 'الفيدرالي', time: '22:00', impact: 3 });
      // لا يوجد توقع منشور لاجتماع يناير في الإعداد، فلا تُعرض قيمة مختلقة.
      expect(v.event!.expected).toEqual([]);
      expect(v.event!.primary).toBeNull();
    } finally {
      t.clock.set('2026-12-09T21:00:00Z');
    }
  });

  it('minImpact من الإعداد: عند 2 يظهر المحضر إن كان الأقرب', async () => {
    const w = t.ctx.cfg.app.widgets;
    const prev = w.minImpact;
    w.minImpact = 2;
    t.clock.set('2026-12-10T14:00:00Z');
    try {
      const v = await getJson<WidgetsDTO>(t.app, '/api/widgets');
      expect(v.event).toMatchObject({ id: 'minutes-2026-12-09', label: 'محضر الفيدرالي', tag: 'المحضر', impact: 2, expected: [], primary: null });
    } finally {
      w.minImpact = prev;
      t.clock.set('2026-12-09T21:00:00Z');
    }
  });

  it('قائمة الأحداث لا تكشف الحقل الداخلي للقيم المتوقعة', async () => {
    const ev = await getJson(t.app, '/api/events');
    expect(ev.upcoming[0]).not.toHaveProperty('expect');
    expect(ev.upcoming[0]).not.toHaveProperty('at');
  });
});
