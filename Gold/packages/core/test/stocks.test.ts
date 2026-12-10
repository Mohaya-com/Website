import { describe, expect, it } from 'vitest';
import { FACTORS, scoreStocks, topPicks, tradePlan, stockPathGeometry, scoreRingColor, scoreTier, confidenceOf, sectorStrength, exposure, type StockInput, type MacroTrends } from '../src';
import { sectorProfiles, stockParams } from './config';

/** نسخة حرفية من حساب "المسار المتوقع" في Stocks.dc.html للمقارنة. */
function designPath(x: { exp: number; tgt: number; stop: number }) {
  const top = x.tgt + 0.6, bot = x.stop - 0.6;
  const y = (v: number) => 8 + (top - v) / (top - bot) * 144;
  const f1 = (n: number) => n.toFixed(1);
  const steps = [0, 0.15, 0.35, 0.6, 0.8, 1];
  const sig = (x.tgt - x.stop) * 0.42;
  const band = (w: number) => {
    const up = steps.map((t) => [t * 290, y(x.exp * t + w * sig * Math.sqrt(t))]);
    const dn = steps.map((t) => [t * 290, y(x.exp * t - w * sig * Math.sqrt(t))]).reverse();
    return 'M' + up.concat(dn).map((q) => f1(q[0]!) + ',' + f1(q[1]!)).join(' L') + ' Z';
  };
  const medPts = steps.map((t) => [t * 290, y(x.exp * Math.pow(t, 0.8))]);
  let tT = Math.round(y(x.tgt) - 8), tE = Math.round(y(0) - 8), tS = Math.round(y(x.stop) - 8);
  if (tE - tT < 16) tT = tE - 16;
  if (tS - tE < 16) tS = tE + 16;
  return { yTgt: f1(y(x.tgt)), yEntry: f1(y(0)), yStop: f1(y(x.stop)), tTgt: tT, tEntry: tE, tStop: tS, b80: band(1.28), b50: band(0.67), med: 'M' + medPts.map((q) => f1(q[0]!) + ',' + f1(q[1]!)).join(' L') };
}

const DESIGN = [
  { exp: 1.6, tgt: 2.2, stop: -1.0 }, { exp: 1.9, tgt: 2.6, stop: -1.2 }, { exp: 1.4, tgt: 2.0, stop: -0.9 }, { exp: 1.8, tgt: 2.5, stop: -1.2 },
  { exp: 1.0, tgt: 1.5, stop: -0.7 }, { exp: 0.9, tgt: 1.4, stop: -0.7 }, { exp: 1.5, tgt: 2.4, stop: -1.3 }, { exp: 0.8, tgt: 1.3, stop: -0.7 },
  { exp: 1.2, tgt: 2.0, stop: -1.1 }, { exp: 0.8, tgt: 1.4, stop: -0.8 },
];

const base = (o: Partial<StockInput> & Pick<StockInput, 'id' | 'sector' | 'market'>): StockInput => ({
  name: o.id, ticker: o.id, last: 50, changePct: 0, atr: 1, rsi: 55, perfW: 1, relVolume: 1, avgValue: 1e8, sma20: 49, sma50: 48, corr: null, ...o,
});

const hawkish: MacroTrends = { rates: 1, oil: 0, dollar: 0.6, eventToday: { title: 'مؤشر التضخم' } };

describe('الأسهم مستقلة تماماً عن الذهب', () => {
  it('العوامل: الفائدة والنفط والدولار فقط', () => {
    expect([...FACTORS]).toEqual(['rates', 'oil', 'dollar']);
    for (const p of Object.values(sectorProfiles)) expect(Object.keys(p)).not.toContain('gold');
    expect(JSON.stringify(sectorProfiles)).not.toMatch(/ذهب|gold/i);
  });
});

describe('خطة الصفقة', () => {
  it('الوقف من متوسط المدى الحقيقي مع حد أدنى، والعائد/المخاطرة ضمن الحدود', () => {
    const p = tradePlan(base({ id: 'a', sector: 'banks', market: 'sa', atr: 1.2, last: 60 }), 60, 70, stockParams);
    expect(p.stopPct).toBeCloseTo(-Math.max(stockParams.minStopPct, stockParams.stopAtrMult * 2), 1);
    expect(p.rr).toBeGreaterThanOrEqual(stockParams.rrMin - 0.1);
    expect(p.rr).toBeLessThanOrEqual(stockParams.rrMax + 0.1);
    expect(p.expPct).toBeLessThan(p.tgtPct);
    const tiny = tradePlan(base({ id: 'b', sector: 'banks', market: 'sa', atr: 0.05, last: 60 }), 50, 50, stockParams);
    expect(tiny.stopPct).toBe(-stockParams.minStopPct);
  });
});

describe('ترتيب الأسهم', () => {
  const inputs = [
    base({ id: 'bank', sector: 'banks', market: 'sa' }),
    base({ id: 'util', sector: 'utilities', market: 'us' }),
    base({ id: 'tech', sector: 'tech', market: 'us' }),
    base({ id: 'noprice', sector: 'banks', market: 'sa', last: null }),
    base({ id: 'nosector', sector: 'unknown', market: 'sa' }),
  ];
  const scored = scoreStocks(inputs, sectorProfiles, hawkish, stockParams);
  it('يستبعد الأسهم بلا سعر أو بلا قطاع معروف', () => {
    expect(scored.map((s) => s.id).sort()).toEqual(['bank', 'tech', 'util']);
  });
  it('الدرجة = 35% أثر الحدث + 35% زخم + 30% خطة', () => {
    for (const s of scored) {
      const w = stockParams.weights;
      expect(Math.abs(s.score - (w.event * s.eventScore + w.momentum * s.momentumScore + w.plan * s.planScore))).toBeLessThanOrEqual(1);
    }
  });
  it('رفع الفائدة يرفع البنوك ويضغط على التقنية', () => {
    const by = Object.fromEntries(scored.map((s) => [s.id, s]));
    expect(by.bank!.eventScore).toBeGreaterThan(50);
    expect(by.tech!.eventScore).toBeLessThan(50);
    expect(scored[0]!.id).toBe('bank');
  });
  it('الترتيب تنازلي، والأول يحمل سبب "أعلى درجة"', () => {
    const top = topPicks(scored, 10);
    expect(top.map((s) => s.rank)).toEqual([1, 2, 3]);
    expect(top[0]!.reasons).toContain('أعلى درجة في النموذج لجلسة اليوم');
    for (const s of top) {
      expect(s.reasons.length).toBeGreaterThanOrEqual(2);
      expect(s.risk.length).toBeGreaterThan(5);
      expect(s.reasons.join(' ') + s.risk).not.toMatch(/ذهب/);
    }
  });
  it('الثقة ضمن الحدود ومتزايدة مع الدرجة', () => {
    expect(confidenceOf(88, stockParams)).toBeGreaterThan(confidenceOf(60, stockParams));
    expect(confidenceOf(100, stockParams)).toBeLessThanOrEqual(stockParams.confMax);
  });
  it('مزج الارتباطات المقاسة مع ملف القطاع', () => {
    const e = exposure(sectorProfiles.banks!, { rates: 0 }, 0.5);
    expect(e.rates).toBeCloseTo(sectorProfiles.banks!.rates / 2);
    expect(e.oil).toBe(sectorProfiles.banks!.oil);
  });
  it('أقوى القطاعات يوم رفع الفائدة', () => {
    const st = sectorStrength(sectorProfiles, hawkish, stockParams);
    expect(st.strong).toContain(sectorProfiles.banks!.group);
  });
});

describe('مطابقة التصميم', () => {
  it('هندسة "المسار المتوقع" مطابقة حرفياً لكل أسهم التصميم', () => {
    for (const x of DESIGN) expect(stockPathGeometry(x.exp, x.tgt, x.stop)).toEqual(designPath(x));
  });
  it('مستوى حلقة الدرجة ولونها من حدود الإعداد', () => {
    const tiers = stockParams.ringTiers;
    expect(scoreRingColor(scoreTier(tiers[0]! + 8, tiers))).toBe('#E2BE6A');
    expect(scoreRingColor(scoreTier(tiers[0]!, tiers))).toBe('#E2BE6A');
    expect(scoreRingColor(scoreTier(tiers[1]! + 4, tiers))).toBe('#D9C08A');
    expect(scoreRingColor(scoreTier(tiers[1]! - 3, tiers))).toBe('#B8A37A');
    expect(scoreTier(50, [])).toBe(0);
  });
});

describe('اتجاهات العوامل للأسهم', () => {
  const series = (start: number, step: number, n = 30) => Array.from({ length: n }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, value: start + step * i }));
  const P = { windowDays: 20, rates: 0.25, fedWindowDays: 30, fedStep: 0.25, oil: 5, dollar: 1.5 };
  it('ارتفاع العائد وقرار رفع يعطيان اتجاه فائدة موجباً قوياً', async () => {
    const { macroTrends } = await import('../src');
    const t = macroTrends(
      { us10y: series(4.0, 0.01), fedTarget: [{ date: '2026-09-17', upper: 4.0 }, { date: '2026-11-25', upper: 4.25 }], brent: series(80, 0), dollar: series(100, 0), now: new Date('2026-11-30T12:00:00Z') },
      P,
    );
    // Δ10y = 0.20 → 0.8، ورفعة واحدة → 1، المجموع 1.8 → tanh ≈ 0.95
    expect(t.rates).toBeCloseTo(Math.round(Math.tanh(0.2 / 0.25 + 1) * 100) / 100, 2);
    expect(t.oil).toBe(0);
    expect(t.dollar).toBe(0);
  });
  it('هبوط النفط والدولار يعطي اتجاهين سالبين', async () => {
    const { macroTrends } = await import('../src');
    const t = macroTrends({ us10y: [], fedTarget: [], brent: series(80, -0.2), dollar: series(100, -0.05), now: new Date('2026-11-30T12:00:00Z') }, P);
    expect(t.rates).toBe(0);
    expect(t.oil).toBeLessThan(0);
    expect(t.dollar).toBeLessThan(0);
  });
  it('مطابقة الفعل لجنس الاسم', async () => {
    const { factorMove } = await import('../src');
    expect(factorMove('rates', true)).toBe('الفائدة ترتفع');
    expect(factorMove('rates', false)).toBe('الفائدة تتراجع');
    expect(factorMove('oil', true)).toBe('النفط يرتفع');
    expect(factorMove('dollar', false)).toBe('الدولار يتراجع');
  });
});
