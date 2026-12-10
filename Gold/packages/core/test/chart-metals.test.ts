import { describe, expect, it } from 'vitest';
import { chartPoints, smoothPath, linePath, bandPath, spreadLabels, metalRows, rowPriceText, gramPriceSar, goldSilverRatio } from '../src';

describe('رسم المنحنى', () => {
  it('يوزع النقاط على العرض ويضع الأعلى قرب الحافة العليا', () => {
    const { pts, yOf } = chartPoints([10, 20, 15], 350, 160, 14, 14);
    expect(pts.map((p) => p[0])).toEqual([0, 175, 350]);
    expect(pts[1]![1]).toBe(14);
    expect(pts[0]![1]).toBe(146);
    expect(yOf(15)).toBe(80);
  });
  it('المنحنى الناعم يطابق خوارزمية التصميم حرفياً', () => {
    // نسخة من Main.dc.html
    const designPath = (pts: number[][]) => {
      const f = (n: number) => n.toFixed(1);
      let d = 'M' + f(pts[0]![0]!) + ',' + f(pts[0]![1]!);
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] || p2;
        const c1x = p1[0]! + (p2[0]! - p0[0]!) / 6, c1y = p1[1]! + (p2[1]! - p0[1]!) / 6;
        const c2x = p2[0]! - (p3[0]! - p1[0]!) / 6, c2y = p2[1]! - (p3[1]! - p1[1]!) / 6;
        d += ' C' + f(c1x) + ',' + f(c1y) + ' ' + f(c2x) + ',' + f(c2y) + ' ' + f(p2[0]!) + ',' + f(p2[1]!);
      }
      return d;
    };
    const values = [3712, 3718, 3709, 3742, 3698, 3730, 3724, 3751, 3690, 3705, 3733, 3720, 3724];
    const { pts } = chartPoints(values, 350, 160, 14, 14);
    expect(smoothPath(pts)).toBe(designPath(pts));
    expect(smoothPath([[0, 100], [100, 50], [200, 80]])).toBe('M0.0,100.0 C16.7,91.7 66.7,53.3 100.0,50.0 C133.3,46.7 183.3,75.0 200.0,80.0');
  });
  it('خطوط ونطاقات', () => {
    expect(linePath([[0, 1], [2, 3]])).toBe('M0.0,1.0 L2.0,3.0');
    expect(bandPath([[0, 1], [2, 1]], [[0, 5], [2, 5]])).toBe('M0.0,1.0 L2.0,1.0 L2.0,5.0 L0.0,5.0 Z');
  });
  it('تباعد التسميات كي لا تتداخل', () => {
    expect(spreadLabels(70, 75, 80, 16)).toEqual([59, 75, 91]);
    expect(spreadLabels(10, 75, 120, 16)).toEqual([10, 75, 120]);
  });
});

describe('العيارات والسعر المحلي', () => {
  const usdSar = 3.75;
  it('غرام الذهب الصافي بالريال', () => {
    expect(gramPriceSar(3724, usdSar)).toBeCloseTo(448.98, 2);
  });
  it('صفوف الذهب كما في التصميم (24/22/21/18)', () => {
    const rows = metalRows('gold', 3724, usdSar);
    expect(rows.map((r) => r.badge)).toEqual(['24', '22', '21', '18']);
    expect(rows[2]!.priceSar).toBeCloseTo((448.98 * 21) / 24, 1);
    expect(rowPriceText(rows[0]!.priceSar, 'SAR', usdSar)).toBe('448.98 ر.س');
    expect(rowPriceText(rows[0]!.priceSar, 'USD', usdSar)).toBe('$119.73');
  });
  it('صفوف الفضة: غرام 999 و925 وأونصة وسبيكة كيلو', () => {
    const rows = metalRows('silver', 45.6, usdSar);
    expect(rows.map((r) => r.badge)).toEqual(['999', '925', '1oz', '1kg']);
    expect(rows[2]!.priceSar).toBeCloseTo(45.6 * 3.75 * 0.999, 6);
    // السبيكة فوق 1000 تُعرض بلا كسور
    expect(rowPriceText(rows[3]!.priceSar, 'SAR', usdSar)).toMatch(/^[\d,]+ ر\.س$/);
  });
  it('نسبة الذهب إلى الفضة', () => {
    expect(goldSilverRatio(3724, 45.6).toFixed(1)).toBe('81.7');
  });
});
