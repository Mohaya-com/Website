import { describe, expect, it } from 'vitest';
import {
  radarOptions, surpriseSteps, surpriseReactions, surpriseHeadline, impliedEventMovePct, isUnusualVol, cotSignal, sentimentComposite, sentimentLabel, sentimentMarkerPct,
  factorCorrelations, corrCellBg, withLi, joinAr,
  portfolioTotals, allocationSegments, qtyLabel, scenarioImpacts, exposureRange, positionSize, type ValuedHolding, type DatedValue,
} from '../src';
import { events, model, portfolio } from './config';

const radar = events.radar;

describe('رادار المفاجأة', () => {
  it('الخيارات حول المتوقع وعدد الخطوات لكل خيار', () => {
    const opts = radarOptions(0.3, radar.step, radar.span);
    expect(opts.map((o) => o.label)).toEqual(['0.1%', '0.2%', '0.3%', '0.4%', '0.5%']);
    expect(opts.map((o) => o.sub)).toEqual(['أقل', 'أقل', 'المتوقع', 'أعلى', 'أعلى']);
    expect(opts.map((o) => surpriseSteps(o.value, 0.3, radar.step))).toEqual([-2, -1, 0, 1, 2]);
    expect(radarOptions(0.1, 0.1, 2)[0]!.label).toBe('−0.1%');
    expect(radarOptions(0.1, 0.1, 2)[1]!.label).toBe('0.0%');
  });
  it('ردود الفعل مطابقة لمعادلة التصميم', () => {
    const r = surpriseReactions(1, radar.coefs, radar.maxAbs);
    expect(r.map((x) => x.text)).toEqual(['−0.6%', '−1.1%', '+0.4%', '+0.3%']);
    expect(r[0]!.negPct).toBeCloseTo((0.6 / 2.4) * 100);
    expect(r[2]!.posPct).toBeCloseTo((0.4 / 2.4) * 100);
    expect(surpriseReactions(0, radar.coefs, radar.maxAbs).every((x) => x.text === '≈ 0%')).toBe(true);
    // لا تتجاوز 100%
    expect(surpriseReactions(5, radar.coefs, radar.maxAbs)[1]!.negPct).toBe(100);
  });
  it('العنوان بحسب اتجاه المفاجأة', () => {
    expect(surpriseHeadline(0, 0.1, radar.coefs)).toEqual({ text: 'مطابق للتوقعات: حركة محدودة غالباً', tone: 'neutral' });
    expect(surpriseHeadline(-1, 0.1, radar.coefs)).toEqual({ text: 'أقل من المتوقع بـ 0.1: دعم للذهب والفضة', tone: 'positive' });
    const up = surpriseHeadline(2, 0.1, radar.coefs);
    expect(up.tone).toBe('negative');
    expect(up.text).toBe('أعلى من المتوقع بـ 0.2: ضغط على الذهب والفضة ودعم للبنوك السعودية والدولار');
  });
  it('أدوات اللغة', () => {
    expect(withLi('الذهب')).toBe('للذهب');
    expect(withLi('سابك')).toBe('لـسابك');
    expect(joinAr(['أ', 'ب', 'ج'])).toBe('أ، ب وج');
  });
});

describe('الحركة المسعّرة من تذبذب الذهب', () => {
  it('GVZ السنوي إلى حركة يوم الحدث', () => {
    expect(impliedEventMovePct(19.05, 1)).toBeCloseTo(1.2, 1);
    expect(impliedEventMovePct(19.05, 1.6)).toBeCloseTo(1.92, 1);
  });
  it('غير معتاد إذا تجاوز الوسيط بالنسبة المحددة', () => {
    expect(isUnusualVol(20, [15, 16, 17, 18], model.impliedMove.unusualRatio)).toBe(true);
    expect(isUnusualVol(17, [15, 16, 17, 18], model.impliedMove.unusualRatio)).toBe(false);
  });
});

describe('المعنويات', () => {
  it('مراكز المضاربين من موقعها التاريخي', () => {
    const hist = Array.from({ length: 100 }, (_, i) => i);
    expect(cotSignal([...hist, 95], [0.3, 0.7]).dir).toBe(1);
    expect(cotSignal([...hist, 5], [0.3, 0.7]).dir).toBe(-1);
    expect(cotSignal([...hist, 50], [0.3, 0.7]).value).toBe('محايدة');
    expect(cotSignal([], [0.3, 0.7]).value).toBe('غير متاح');
  });
  it('المؤشر المركب والتسمية وموضع المؤشر', () => {
    const w = model.sentiment.weights;
    const v = sentimentComposite([{ dir: 1, weight: w.centralBanks }, { dir: -1, weight: w.etfFlows }, { dir: 0, weight: w.speculators }]);
    expect(v).toBeCloseTo(0.1);
    expect(sentimentLabel(v, model.sentiment.labels)).toBe('محايدة تميل للإيجابية');
    expect(sentimentMarkerPct(v, model.sentiment.markerScale)).toBe(54);
    expect(sentimentMarkerPct(5, 1)).toBe(97);
  });
});

describe('جدول الحساسية', () => {
  const days = (n: number, f: (i: number) => number): DatedValue[] =>
    Array.from({ length: n }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10), value: f(i) }));
  it('ارتباط موجب مع النفط وسالب مع الدولار', () => {
    const noise = (i: number) => Math.sin(i * 1.7) * 0.5 + Math.cos(i * 0.9) * 0.3;
    const oil = days(120, (i) => 80 + noise(i) * 3 + i * 0.01);
    const stock = days(120, (i) => 30 + noise(i) * 1.2);
    const dollar = days(120, (i) => 100 - noise(i) * 0.8);
    const rates = days(120, (i) => 4 + Math.sin(i * 2.3) * 0.05);
    const c = factorCorrelations(stock, { oil, rates, dollar }, 90, 20);
    expect(c.oil!).toBeGreaterThan(0.8);
    expect(c.dollar!).toBeLessThan(-0.8);
    expect(Math.abs(c.rates!)).toBeLessThan(0.6);
  });
  it('بيانات قليلة لا تعطي رقماً', () => {
    expect(factorCorrelations(days(5, (i) => i), { oil: days(5, (i) => i), rates: days(5, (i) => i), dollar: days(5, (i) => i) }, 90, 20).oil).toBeNull();
  });
  it('لون الخلية', () => {
    expect(corrCellBg(0.5)).toBe('rgba(116,212,166,0.3)');
    expect(corrCellBg(-0.5)).toBe('rgba(242,146,95,0.3)');
    expect(corrCellBg(null)).toBe('transparent');
  });
});

const H = (key: string, category: ValuedHolding['category'], value: number, cost: number, dayPct = 0, sensKey: string = category): ValuedHolding => ({
  id: key, key, label: key, category, qtyLabel: '', value, cost, dayPct, sensKey,
});

describe('وصف الكمية', () => {
  it('غرام وكيلوغرام وأسهم', () => {
    expect(qtyLabel('metal', 150)).toBe('150 غرام');
    expect(qtyLabel('metal', 2000)).toBe('2 كغ');
    expect(qtyLabel('metal', 1500)).toBe('1.5 كغ');
    expect(qtyLabel('metal', 12.5)).toBe('12.50 غرام');
    expect(qtyLabel('stock', 1000)).toBe('1,000 سهم');
  });
});

describe('المحفظة', () => {
  const hs = [H('g', 'gold', 60000, 50000, 1), H('s', 'silver', 10000, 12000, -2), H('b', 'stocks', 20000, 18000, 0.5, 'banks'), H('c', 'cash', 10000, 10000)];
  it('الإجمالي والربح منذ الشراء', () => {
    const t = portfolioTotals(hs);
    expect(t.total).toBe(100000);
    expect(t.plAbs).toBe(10000);
    expect(t.plPct).toBeCloseTo(11.11, 2);
    expect(t.dayAbs).toBeCloseTo((60000 * 0.01) / 1.01 - (10000 * 0.02) / 0.98 + (20000 * 0.005) / 1.005, 6);
  });
  it('قطع الدائرة بمعادلة التصميم', () => {
    const seg = allocationSegments(hs, portfolio.categories as never);
    const C = 2 * Math.PI * 44;
    expect(seg.map((s) => s.pct)).toEqual(['60.0%', '10.0%', '20.0%', '10.0%']);
    expect(seg[0]!.dash).toBe((0.6 * C - 2).toFixed(1) + ' ' + C.toFixed(1));
    expect(seg[1]!.off).toBe((-0.6 * C).toFixed(1));
  });
  it('أثر سيناريو التضخم', () => {
    const sens = portfolio.scenarios.cpi.sens as Record<string, number[]>;
    const imp = scenarioImpacts(hs, sens, 0);
    expect(imp[0]).toBeCloseTo((60000 * sens.gold![0]!) / 100);
    expect(imp[2]).toBeCloseTo((20000 * sens.banks![0]!) / 100);
    expect(imp[3]).toBe(0);
    const r = exposureRange(hs, sens, 3);
    expect(r.lo).toBeLessThan(0);
    expect(r.hi).toBeGreaterThan(0);
    expect(r.totals).toHaveLength(3);
  });
});

/** نسخة من منطق حاسبة الحجم في Portfolio.dc.html للمقارنة. */
function designSizing(cap: number, risk: number, en: number, st: number) {
  let units = 0, warn = '';
  const valid = isFinite(cap) && isFinite(risk) && isFinite(en) && isFinite(st) && cap > 0 && risk > 0 && en > 0;
  if (!valid) warn = 'أدخل أرقاماً صحيحة في كل الحقول';
  else if (st >= en) warn = 'وقف الخسارة يجب أن يكون أقل من سعر الدخول';
  else units = Math.floor(cap * risk / 100 / (en - st));
  const posVal = units * en;
  if (!warn && posVal > cap) warn = 'حجم الصفقة يتجاوز رأس المال، فقرّب وقف الخسارة أو خفّض المخاطرة';
  if (!warn && risk > 3) warn = 'مخاطرة أعلى من 3% في صفقة واحدة تعتبر مرتفعة لمعظم المستثمرين';
  return { units, warn: warn || null };
}

describe('حاسبة حجم الصفقة', () => {
  const cases: [number, number, number, number][] = [
    [100000, 1, 449, 440], [100000, 1, 61.3, 58.5], [100000, 5, 449, 440], [100000, 1, 449, 449], [100000, 1, 449, 448.9],
    [NaN, 1, 449, 440], [0, 1, 449, 440], [50000, 2, 100, 90], [100000, -1, 449, 440],
  ];
  it('مطابقة للتصميم في كل الحالات', () => {
    for (const [cap, risk, en, st] of cases) {
      const r = positionSize({ capital: cap, riskPct: risk, entry: en, stop: st, maxRiskWarnPct: portfolio.sizing.maxRiskWarnPct });
      const d = designSizing(cap, risk, en, st);
      expect([r.units, r.warn]).toEqual([d.units, d.warn]);
    }
  });
  it('أقصى خسارة لا تتجاوز المخاطرة المحددة', () => {
    const r = positionSize({ capital: 100000, riskPct: 1, entry: 449, stop: 440, maxRiskWarnPct: 3 });
    expect(r.units).toBe(111);
    expect(r.maxLoss!).toBeLessThanOrEqual(1000);
    expect(r.posPct!).toBeCloseTo((111 * 449) / 1000, 6);
  });
});
