import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ForecastDTO, TrackRecordDTO } from '@meyar/core';
import { backtest } from '../src/services/model';
import { getJson, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

describe('التنبؤ', () => {
  it('ثلاثة آفاق مرتبة ونطاقات متداخلة صحيحة', async () => {
    const f = await getJson<ForecastDTO>(t.app, '/api/forecast');
    expect(f.horizons.map((h) => h.key)).toEqual(['week', 'month', 'q']);
    expect(f.horizons.map((h) => h.name)).toEqual(['أسبوع', 'شهر', '3 أشهر']);
    expect(f.last).toBe(3724);
    expect(f.hist).toHaveLength(17);
    let prevWidth = 0;
    for (const h of f.horizons) {
      expect(h.lo80).toBeLessThan(h.lo50);
      expect(h.lo50).toBeLessThan(h.median);
      expect(h.median).toBeLessThan(h.hi50);
      expect(h.hi50).toBeLessThan(h.hi80);
      expect(h.score).toBeGreaterThanOrEqual(-1);
      expect(h.score).toBeLessThanOrEqual(1);
      expect(h.confidence).toBeGreaterThanOrEqual(t.ctx.cfg.model.forecast.confidence.min);
      expect(h.confidence).toBeLessThanOrEqual(t.ctx.cfg.model.forecast.confidence.max);
      expect(h.label.length).toBeGreaterThan(0);
      expect(h.expPct).toBeCloseTo((h.median / f.last - 1) * 100, 6);
      // النطاق يتسع مع طول الأفق
      expect(h.hi80 - h.lo80).toBeGreaterThan(prevWidth);
      prevWidth = h.hi80 - h.lo80;
    }
  });
  it('حالة السوق والعوامل والسجل المختصر', async () => {
    const f = await getJson<ForecastDTO>(t.app, '/api/forecast');
    expect(['up', 'down', 'range']).toContain(f.regime.kind);
    expect(f.regime.note.length).toBeGreaterThan(0);
    expect(f.drivers.length).toBeGreaterThan(0);
    expect(f.drivers.length).toBeLessThanOrEqual(t.ctx.cfg.model.drivers.maxShown);
    expect(f.drivers[0]!.title).toContain('رفع الفائدة');
    expect(f.drivers.some((d) => d.dir === 0 && d.title.includes('CPI'))).toBe(true);
    for (const d of f.drivers) expect(d.why.length).toBeGreaterThan(0);
    expect(f.track?.label).toBe('سنة');
    expect(f.track!.n).toBeGreaterThan(0);
    expect(f.meta.sources[0]!.name).toBe('عينة توضيحية');
  });
});

describe('سجل الأداء', () => {
  it('الفترات والمقاييس والمنحنيات', async () => {
    const r = await getJson<TrackRecordDTO>(t.app, '/api/track-record');
    expect(r.periods.map((p) => p.key)).toEqual(['q', 'y', 'all']);
    for (const p of r.periods) {
      expect(p.hit).toBeGreaterThanOrEqual(0);
      expect(p.hit).toBeLessThanOrEqual(100);
      expect(p.maxDD).toBeLessThanOrEqual(0);
      expect(p.stCurve).toHaveLength(t.ctx.cfg.app.trackRecord.curvePoints);
      expect(p.bhCurve).toHaveLength(t.ctx.cfg.app.trackRecord.curvePoints);
      expect(p.bhCurve[0]).toBe(0);
      expect(p.stCurve.at(-1)).toBeCloseTo(p.strategy, 6);
      expect(p.insight.length).toBeGreaterThan(0);
    }
    expect(r.periods[2]!.n).toBeGreaterThanOrEqual(r.periods[1]!.n);
    expect(r.periods[1]!.n).toBeGreaterThanOrEqual(r.periods[0]!.n);
    expect(r.regimes.map((x) => x.name)).toEqual(['اتجاه صاعد', 'اتجاه هابط', 'تذبذب عرضي']);
    expect(r.signals.length).toBeLessThanOrEqual(t.ctx.cfg.app.trackRecord.latestSignals);
    expect(r.signals[0]!.sub).toMatch(/^\d{1,2} \S+ · /);
    expect(r.rules.holdDays).toBe(t.ctx.cfg.model.signals.holdDays);
  });

  it('لا نظر إلى المستقبل: قطع البيانات لا يغيّر الإشارات السابقة', async () => {
    const full = backtest(t.ctx).map((s) => ({ ...s }));
    const cut = '2026-06-30';
    const t2 = await testApp();
    try {
      t2.ctx.store.update((s) => {
        s.daily.gold = s.daily.gold.filter((b) => b.date <= cut);
        s.daily.silver = s.daily.silver.filter((b) => b.date <= cut);
      });
      const part = backtest(t2.ctx);
      const closedBefore = (xs: typeof full) => xs.filter((s) => s.exitAt && s.exitAt <= cut).map((s) => [s.id, s.side, s.price, s.exitAt, s.returnPct]);
      expect(closedBefore(part)).toEqual(closedBefore(full));
      expect(closedBefore(part).length).toBeGreaterThan(10);
    } finally {
      await t2.close();
    }
  });

  it('كل إشارة لها وقف وهدف في الاتجاه الصحيح', () => {
    for (const s of backtest(t.ctx)) {
      if (s.side === 'buy') expect(s.stop < s.price && s.target > s.price).toBe(true);
      else expect(s.stop > s.price && s.target < s.price).toBe(true);
      expect(s.source).toBe(s.issuedAt.slice(0, 10) < t.ctx.cfg.app.launchDate ? 'backtest' : 'live');
    }
  });
});
