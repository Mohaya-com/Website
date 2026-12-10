import { describe, expect, it } from 'vitest';
import {
  evaluateExit, equityCurve, maxDrawdown, trackMetrics, buyHoldCurve, regimeHitRates, type SignalRecord, type Bar,
  hasCrossed, quickTarget, distancePct, naturalDirection, spikeMove,
  matchesFilter, pickHero, etToUtc, minutesRelease, sessionWindow,
} from '../src';
import { app, events } from './config';

const bar = (date: string, high: number, low: number, close: number): Bar => ({ date, high, low, close });

describe('تقييم الإشارات', () => {
  const sig = { side: 'buy' as const, price: 100, stop: 97, target: 105 };
  it('الوقف أولاً إن ضُرب الوقف والهدف في الشمعة نفسها', () => {
    const r = evaluateExit(sig, [bar('d1', 106, 96, 101)], 5, 8)!;
    expect(r.exitReason).toBe('stop');
    expect(r.returnPct).toBeCloseTo(-3 - 0.08);
  });
  it('الهدف', () => {
    const r = evaluateExit(sig, [bar('d1', 102, 99, 101), bar('d2', 105.5, 100, 105)], 5, 0)!;
    expect([r.exitReason, r.exitAt]).toEqual(['target', 'd2']);
    expect(r.returnPct).toBeCloseTo(5, 9);
  });
  it('الخروج بالوقت عند إغلاق اليوم الخامس', () => {
    const after = Array.from({ length: 6 }, (_, i) => bar('d' + (i + 1), 102, 99, 100 + i * 0.2));
    const r = evaluateExit(sig, after, 5, 0)!;
    expect([r.exitReason, r.exitAt]).toEqual(['time', 'd5']);
    expect(r.returnPct).toBeCloseTo(0.8);
  });
  it('لا نتيجة قبل اكتمال المدة', () => {
    expect(evaluateExit(sig, [bar('d1', 102, 99, 101)], 5, 0)).toBeNull();
  });
  it('إشارة بيع: الربح عند الهبوط', () => {
    const r = evaluateExit({ side: 'sell', price: 100, stop: 103, target: 95 }, [bar('d1', 101, 94, 95)], 5, 0)!;
    expect(r.exitReason).toBe('target');
    expect(r.returnPct).toBeCloseTo(5, 9);
  });
});

describe('مقاييس الأداء', () => {
  it('منحنى العائد وأكبر تراجع', () => {
    const c = equityCurve([10, -10, 5]);
    expect(c[1]).toBeCloseTo(10);
    expect(c[2]).toBeCloseTo(-1);
    expect(maxDrawdown(c)).toBeCloseTo(-10);
  });
  it('نسبة الصدق وعامل الربح', () => {
    const m = trackMetrics([2, -1, 3, -1, 1]);
    expect(m.n).toBe(5);
    expect(m.hit).toBe(60);
    expect(m.pf).toBeCloseTo(3);
    expect(m.curve).toHaveLength(6);
    expect(trackMetrics([]).hit).toBe(0);
  });
  it('الشراء والاحتفاظ', () => {
    expect(buyHoldCurve([100, 110, 99]).map((x) => Math.round(x))).toEqual([0, 10, -1]);
  });
  it('الصدق حسب حالة السوق', () => {
    const s = (regime: SignalRecord['regime'], returnPct: number | null): SignalRecord => ({ id: '', asset: 'gold', side: 'buy', issuedAt: '', price: 1, stop: 0, target: 2, regime, title: '', source: 'backtest', returnPct });
    const r = regimeHitRates([s('up', 1), s('up', 2), s('up', -1), s('range', -1), s('range', null)]);
    expect(r).toEqual({ up: 67, down: null, range: 0 });
  });
});

describe('تنبيهات الأسعار', () => {
  it('العبور للأعلى والأسفل مرة واحدة', () => {
    expect(hasCrossed('up', 3800, 3790, 3801)).toBe(true);
    expect(hasCrossed('up', 3800, 3801, 3805)).toBe(false);
    expect(hasCrossed('down', 3650, 3660, 3649)).toBe(true);
    expect(hasCrossed('down', 3650, null, 3640)).toBe(true);
    expect(hasCrossed('down', 3650, 3640, 3660)).toBe(false);
  });
  it('أهداف سريعة ±% بدقة كل معدن', () => {
    expect(quickTarget(3724, 1, 'gold')).toBe(3761);
    expect(quickTarget(3724, -2, 'gold')).toBe(3650);
    expect(quickTarget(45.63, 2, 'silver')).toBe(46.54);
  });
  it('المسافة والاتجاه الطبيعي', () => {
    expect(distancePct(3800, 3724)).toBeCloseTo(2.04, 2);
    expect(naturalDirection(3800, 3724)).toBe('up');
    expect(naturalDirection(3600, 3724)).toBe('down');
  });
  it('الحركة الحادة خلال ساعة', () => {
    const m = 60000;
    const pts = [{ ts: 0, price: 3700 }, { ts: 30 * m, price: 3710 }, { ts: 55 * m, price: 3750 }];
    expect(spikeMove(pts, 60 * m, app.alerts.spikePct)).toBeCloseTo(1.35, 2);
    expect(spikeMove(pts, 60 * m, 2)).toBeNull();
    expect(spikeMove([{ ts: 0, price: 3500 }, { ts: 120 * m, price: 3750 }, { ts: 121 * m, price: 3751 }], 60 * m, 1)).toBeNull();
  });
});

describe('الأحداث والمواعيد', () => {
  it('التصفية', () => {
    const cpi = { impact: 3 as const, category: 'cpi' as const };
    const minutes = { impact: 2 as const, category: 'fed' as const };
    expect(['all', 'high', 'fed', 'cpi'].map((f) => matchesFilter(cpi, f as never))).toEqual([true, true, false, true]);
    expect(['all', 'high', 'fed', 'cpi'].map((f) => matchesFilter(minutes, f as never))).toEqual([true, false, true, false]);
  });
  it('الحدث القادم', () => {
    const list = [{ startsAt: '2027-01-27T19:00:00Z' }, { startsAt: '2026-12-10T13:30:00Z' }, { startsAt: '2026-12-30T19:00:00Z' }];
    expect(pickHero(list, Date.parse('2026-12-10T00:00:00Z'))!.startsAt).toBe('2026-12-10T13:30:00Z');
    expect(pickHero(list, Date.parse('2026-12-11T00:00:00Z'))!.startsAt).toBe('2026-12-30T19:00:00Z');
    expect(pickHero(list, Date.parse('2027-02-01T00:00:00Z'))!.startsAt).toBe('2027-01-27T19:00:00Z');
  });
  it('مواعيد ملف الإعداد بتوقيت نيويورك إلى UTC', () => {
    const cpi = events.cpi.releases[0]!;
    expect(etToUtc(cpi.date, events.cpi.releaseTimeET).toISOString()).toBe('2026-12-10T13:30:00.000Z');
    expect(etToUtc('2027-01-27', events.fomc.decisionTimeET).toISOString()).toBe('2027-01-27T19:00:00.000Z');
    expect(minutesRelease('2026-12-09', events.fomc.minutesLagDays, events.fomc.minutesTimeET).toISOString()).toBe('2026-12-30T19:00:00.000Z');
  });
  it('جلسات التداول بتوقيت الرياض', () => {
    const sa = sessionWindow(app.sessions.sa, new Date('2026-12-10T08:00:00Z'));
    expect(sa.label).toBe('10:00 – 15:00');
    expect(sa.isOpen).toBe(true);
    expect(sa.midText).toBe('12:30');
    const usWinter = sessionWindow(app.sessions.us, new Date('2026-12-10T15:00:00Z'));
    expect([usWinter.openText, usWinter.closeText]).toEqual(['17:30', '00:00']);
    const usSummer = sessionWindow(app.sessions.us, new Date('2026-07-15T15:00:00Z'));
    expect(usSummer.openText).toBe('16:30');
    // الجمعة ليست يوم تداول في السوق السعودية
    expect(sessionWindow(app.sessions.sa, new Date('2026-12-11T08:00:00Z')).isTradingDay).toBe(false);
  });
});
