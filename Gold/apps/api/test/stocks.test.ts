import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StocksDTO } from '@meyar/core';
import { getJson, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

describe('الأسهم', () => {
  it('الجلسات بتوقيت الرياض وتاسي وتاريخ الإغلاق', async () => {
    const s = await getJson<StocksDTO>(t.app, '/api/stocks');
    expect(s.sessions).toEqual([
      { market: 'sa', name: 'تداول السعودية', label: 'الجلسة 10:00 – 15:00', times: ['10:00', '12:30', '15:00'], state: 'later', stateText: 'تفتح 10:00', note: 'تاسي 10,190 · إغلاق 9 ديسمبر' },
      { market: 'us', name: 'السوق الأمريكية', label: 'الجلسة 17:30 – 00:00', times: ['17:30', '20:45', '00:00'], state: 'later', stateText: 'تفتح 17:30', note: 'بتوقيت الرياض' },
    ]);
  });

  it('محركات الجلسة والقطاعات الأقوى والأضعف', async () => {
    const s = await getJson<StocksDTO>(t.app, '/api/stocks');
    expect(s.drivers).toEqual(['مؤشر أسعار المستهلك CPI 16:30، قبل افتتاح السوق الأمريكية بساعة', 'أثر رفع الفائدة أمس: البنوك والطاقة أقوى، والتقنية عالية النمو والمرافق تحت الضغط']);
    expect(s.strong[0]).toBe('البنوك');
    expect(s.weak).toContain('المرافق');
  });

  it('أفضل 10: ترتيب تنازلي وخطة صفقة متسقة', async () => {
    const s = await getJson<StocksDTO>(t.app, '/api/stocks');
    expect(s.items).toHaveLength(t.ctx.cfg.model.stocks.topN);
    expect(s.items.map((x) => x.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (let i = 1; i < s.items.length; i++) expect(s.items[i]!.score).toBeLessThanOrEqual(s.items[i - 1]!.score);
    expect(new Set(s.items.map((x) => x.market))).toEqual(new Set(['sa', 'us']));
    for (const x of s.items) {
      expect(x.stopPct).toBeLessThan(0);
      expect(x.tgtPct).toBeGreaterThan(0);
      expect(x.expPct).toBeGreaterThan(0);
      expect(x.expPct).toBeLessThanOrEqual(x.tgtPct);
      expect(x.rr).toBeCloseTo(Math.round((x.tgtPct / Math.abs(x.stopPct)) * 10) / 10, 6);
      expect(x.confidence).toBeGreaterThanOrEqual(40);
      expect(x.reasons.length).toBeGreaterThanOrEqual(2);
      expect(x.risk.length).toBeGreaterThan(10);
      expect(x.currency).toBe(x.market === 'sa' ? 'SAR' : 'USD');
      expect(JSON.stringify(x)).not.toMatch(/الذهب|ذهب/);
    }
    expect(s.corporate[0]).toEqual({ kind: 'dividend', title: 'stc · توزيع نقدي 0.55 ريال للسهم', sub: 'أُعلن 28 أكتوبر 2026 · توزيع ربع سنوي' });
  });

  it('الأسهم لا ترتبط بالذهب: تغيير أسعار الذهب لا يغيّر الترتيب ولا الخطط', async () => {
    const before = await getJson<StocksDTO>(t.app, '/api/stocks');
    const t2 = await testApp();
    try {
      t2.ctx.store.update((s) => {
        s.daily.gold = s.daily.gold.map((b) => ({ ...b, open: b.open * 1.5, high: b.high * 1.5, low: b.low * 1.5, close: b.close * 1.5 }));
        s.ticks.gold = s.ticks.gold.map((x) => ({ ...x, price: x.price * 0.5 }));
        s.spot.gold = { ...s.spot.gold!, price: 9999 };
        s.macro.gvz = s.macro.gvz.map((x) => ({ ...x, value: x.value * 3 }));
      });
      const after = await getJson<StocksDTO>(t2.app, '/api/stocks');
      expect(after.items).toEqual(before.items);
      expect(after.drivers).toEqual(before.drivers);
    } finally {
      await t2.close();
    }
  });
});
