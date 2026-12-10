import { describe, expect, it } from 'vitest';
import { atr, decideSignal, exitText, type Bar, type Level, type Regime, type SignalParams } from '../src';
import { model } from './config';

const P = model.signals as SignalParams;
const reg = (kind: Regime['kind']): Regime => ({ kind, er: 0, volAnnual: 0.15, shock: false, label: '' });
/** 20 شمعة بمدى ثابت 20 دولاراً وإغلاق 3700. */
const flat: Bar[] = Array.from({ length: 20 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, open: 3700, high: 3710, low: 3690, close: 3700 }));
const lv = (price: number, kind: Level['kind']): Level => ({ price, kind, strength: 2, touches: 2, label: '' });

describe('الإشارات', () => {
  it('ATR يحسب المدى الحقيقي مع الفجوات', () => {
    expect(atr(flat)).toBe(20);
    const gap = [...flat.slice(0, 19), { date: '2026-11-20', open: 3760, high: 3770, low: 3750, close: 3760 }];
    // المدى الحقيقي للشمعة الأخيرة = 3770 − 3700 = 70
    expect(atr(gap)).toBeCloseTo((13 * 20 + 70) / 14, 10);
    expect(atr(flat.slice(0, 10))).toBeNull();
  });

  it('الوقف والهدف بمضاعفات ATR في الاتجاه الصحيح', () => {
    const d = decideSignal({ asset: 'gold', bars: flat, score: 0.6, regime: reg('up'), levels: [], eventSoon: null }, P)!;
    expect(d).toMatchObject({ side: 'buy', kind: 'trend', title: 'شراء الذهب مع الاتجاه', price: 3700 });
    expect(d.stop).toBeCloseTo(3700 - P.stopAtr * 20, 10);
    expect(d.target).toBeCloseTo(3700 + P.targetAtr * 20, 10);
    const s = decideSignal({ asset: 'silver', bars: flat, score: -0.6, regime: reg('down'), levels: [], eventSoon: null }, P)!;
    expect(s).toMatchObject({ side: 'sell', title: 'بيع الفضة مع الاتجاه' });
    expect(s.stop).toBeGreaterThan(3700);
    expect(s.target).toBeLessThan(3700);
  });

  it('لا إشارة اتجاه عكس الاتجاه أو بدرجة ضعيفة', () => {
    expect(decideSignal({ asset: 'gold', bars: flat, score: 0.6, regime: reg('down'), levels: [], eventSoon: null }, P)).toBeNull();
    expect(decideSignal({ asset: 'gold', bars: flat, score: P.enterScore - 0.01, regime: reg('up'), levels: [], eventSoon: null }, P)).toBeNull();
  });

  it('الحدث القريب يسبق قاعدة الاتجاه', () => {
    const d = decideSignal({ asset: 'gold', bars: flat, score: -0.5, regime: reg('up'), levels: [], eventSoon: { short: 'قرار الفيدرالي' } }, P)!;
    expect(d).toMatchObject({ side: 'sell', kind: 'event', title: 'بيع الذهب قبل قرار الفيدرالي' });
  });

  it('التذبذب: ارتداد من الدعم أو بيع عند المقاومة ضمن المسافة المحددة', () => {
    const near = 3700 * (1 - (P.supportBouncePct / 100) * 0.5);
    const far = 3700 * (1 - (P.supportBouncePct / 100) * 2);
    expect(decideSignal({ asset: 'gold', bars: flat, score: 0, regime: reg('range'), levels: [lv(near, 'support')], eventSoon: null }, P)).toMatchObject({ side: 'buy', kind: 'support', title: 'شراء الذهب من الدعم' });
    expect(decideSignal({ asset: 'gold', bars: flat, score: 0, regime: reg('range'), levels: [lv(far, 'support')], eventSoon: null }, P)).toBeNull();
    // درجة سلبية قوية تلغي الارتداد من الدعم
    expect(decideSignal({ asset: 'gold', bars: flat, score: -0.9, regime: reg('range'), levels: [lv(near, 'support')], eventSoon: null }, P)).toBeNull();
    const res = 3700 * (1 + (P.supportBouncePct / 100) * 0.5);
    expect(decideSignal({ asset: 'gold', bars: flat, score: 0, regime: reg('range'), levels: [lv(res, 'resistance')], eventSoon: null }, P)).toMatchObject({ side: 'sell', kind: 'resistance', title: 'بيع الذهب عند المقاومة' });
  });

  it('نص النتيجة', () => {
    expect(exitText('target', 5)).toBe('خرج عند الهدف');
    expect(exitText('stop', 5)).toBe('ضرب وقف الخسارة');
    expect(exitText('time', 5)).toBe('خرج بعد 5 أيام');
    expect(exitText(null, 5)).toBe('مفتوحة');
  });
});
