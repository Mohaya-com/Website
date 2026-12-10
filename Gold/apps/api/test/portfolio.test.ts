import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exposureRange, metalUnitValueSar, portfolioTotals, positionSize, type PortfolioDTO } from '@meyar/core';
import { getJson, H, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

const get = (mode: 'real' | 'paper', headers: Record<string, string> = H) => getJson<PortfolioDTO>(t.app, `/api/portfolio?mode=${mode}`, headers);
const send = async (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown, headers = H) => {
  const r = await t.app.inject({ method, url, headers, ...(payload !== undefined ? { payload } : {}) });
  return { status: r.statusCode, body: r.json() as PortfolioDTO & { error?: string } };
};

describe('المحفظة', () => {
  it('أول فتح ينسخ محفظة العينة ويقيّمها بالأسعار الحالية', async () => {
    const p = await get('real');
    expect(p.mode).toBe('real');
    expect(p.holdings.map((h) => h.label)).toEqual(['ذهب عيار 24', 'ذهب عيار 21', 'فضة نقاء 999', 'مصرف الراجحي', 'أرامكو السعودية', 'معادن', 'نقد']);
    const g24 = p.holdings[0]!;
    const spot = t.ctx.store.get().spot.gold!.price;
    expect(g24.value).toBeCloseTo(150 * metalUnitValueSar('gold', spot, t.ctx.cfg.app.usdSar, 1, 'gram'), 6);
    expect(g24.unitPrice).toBeCloseTo(449, 0);
    expect(p.holdings[3]!.value).toBeCloseTo(300 * t.ctx.store.get().stocks['1120']!.last!, 6);
    expect(p.holdings[6]).toMatchObject({ value: 25000, unitPrice: null, sensKey: 'cash' });
    expect(p.holdings[3]!.sensKey).toBe('banks');
    // الطلب الثاني يقرأ المحفوظ ولا يكرر النسخ
    const again = await get('real');
    expect(again.holdings.map((h) => h.id)).toEqual(p.holdings.map((h) => h.id));
    expect(p.paper).toBeNull();
    expect(p.categories.map((c) => c.label)).toEqual(['ذهب', 'فضة', 'أسهم', 'نقد']);
  });

  it('بطاقة التعرّض لبيانات التضخم والمحاكي', async () => {
    const p = await get('real');
    expect(p.exposure).toEqual({
      scenario: 'cpi',
      title: 'تعرّض محفظتك لبيانات التضخم اليوم',
      time: '16:30',
      note: expect.stringMatching(/^المعادن الثمينة \d+% من محفظتك، لذلك هي أكبر مصدر للحساسية\. حصة البنوك تخفف الأثر جزئياً\.$/),
    });
    expect(p.scenarios.map((s) => s.label)).toEqual(['التضخم · اليوم', 'الفيدرالي · 27 يناير']);
    const cpi = p.scenarios[0]!;
    const r = exposureRange(p.holdings, cpi.sens, cpi.outcomes.length);
    expect(r.lo).toBeLessThan(0);
    expect(r.hi).toBeGreaterThan(0);
  });

  it('حاسبة الحجم: الدخول والوقف من السعر والدعم', async () => {
    const p = await get('real');
    const [gold, stock] = p.sizing.instruments;
    expect(gold).toMatchObject({ key: 'gold', label: 'ذهب عيار 24 · غرام', unit: 'غرام', entry: 449 });
    expect(gold!.stop).toBeLessThan(gold!.entry);
    expect(gold!.hint).toMatch(/^الوقف المقترح تحت دعم \$[\d,]+ للأونصة ≈ [\d,]+ ريال للغرام$/);
    expect(stock).toMatchObject({ key: 'stock', label: 'سهم الراجحي', unit: 'سهم', entry: 61.3 });
    expect(stock!.stop).toBeLessThan(stock!.entry);
    const total = portfolioTotals(p.holdings).total;
    const sz = positionSize({ capital: Math.round(total), riskPct: p.sizing.riskPct, entry: gold!.entry, stop: gold!.stop, maxRiskWarnPct: p.sizing.maxRiskWarnPct });
    expect(sz.maxLoss!).toBeLessThanOrEqual(Math.round(total) * 0.01);
  });

  it('المحفظة الحقيقية: إضافة وتعديل وحذف', async () => {
    let r = await send('POST', '/api/portfolio/real/holdings', { kind: 'metal', metalKey: 'gold18', qty: 20, cost: 6000 });
    expect(r.status).toBe(201);
    const g18 = r.body.holdings.find((h) => h.key === 'gold18')!;
    expect(g18).toMatchObject({ label: 'ذهب عيار 18', qtyLabel: '20 غرام', cost: 6000 });
    // النقد يبقى آخر القائمة
    expect(r.body.holdings[r.body.holdings.length - 1]!.key).toBe('cash');
    r = await send('POST', '/api/portfolio/real/holdings', { kind: 'metal', metalKey: 'gold18', qty: 5, cost: 1500 });
    expect(r.body.holdings.find((h) => h.key === 'gold18')).toMatchObject({ qty: 25, cost: 7500, qtyLabel: '25 غرام' });
    r = await send('PATCH', `/api/portfolio/real/holdings/${g18.id}`, { qty: 1500, cost: 400000 });
    expect(r.body.holdings.find((h) => h.key === 'gold18')).toMatchObject({ qty: 1500, qtyLabel: '1.5 كغ', cost: 400000 });
    r = await send('DELETE', `/api/portfolio/real/holdings/${g18.id}`);
    expect(r.body.holdings.some((h) => h.key === 'gold18')).toBe(false);
    // التحقق
    expect((await send('POST', '/api/portfolio/real/holdings', { kind: 'stock', stockId: '1120', qty: 2.5 })).body.error).toBe('عدد الأسهم يجب أن يكون رقماً صحيحاً');
    expect((await send('POST', '/api/portfolio/real/holdings', { kind: 'stock', stockId: 'XXXX', qty: 1 })).status).toBe(422);
    expect((await send('POST', '/api/portfolio/real/holdings', { kind: 'metal', metalKey: 'gold24', qty: 0 })).body.error).toBe('أدخل كمية صحيحة أكبر من صفر');
    // جهاز آخر لا يرى مقتنيات هذا الجهاز ولا يستطيع تعديلها
    const other = { 'x-device-id': 'other-device-0003' };
    const cash = (await get('real')).holdings.find((h) => h.key === 'cash')!;
    expect((await send('DELETE', `/api/portfolio/real/holdings/${cash.id}`, undefined, other)).status).toBe(404);
  });

  it('التجريبية: الشراء والبيع بسعر السوق من الرصيد الافتراضي', async () => {
    let p = await get('paper');
    expect(p.holdings.map((h) => h.label)).toEqual(['ذهب عيار 24', 'البنك الأهلي السعودي', 'سابك', 'نقد افتراضي']);
    expect(p.paper).toMatchObject({ capital: 100000, cash: 30400, rank: 1, of: 1 });
    expect(portfolioTotals(p.holdings).cost).toBe(100000);
    const price = t.ctx.store.get().stocks['1120']!.last!;
    let r = await send('POST', '/api/portfolio/paper/holdings', { kind: 'stock', stockId: '1120', qty: 100 });
    expect(r.status).toBe(201);
    const rajhi = r.body.holdings.find((h) => h.key === '1120')!;
    expect(rajhi).toMatchObject({ qty: 100, qtyLabel: '100 سهم' });
    expect(rajhi.cost).toBeCloseTo(100 * price, 2);
    expect(r.body.paper!.cash).toBeCloseTo(30400 - 100 * price, 2);
    // البيع الجزئي يعيد القيمة السوقية للنقد
    r = await send('PATCH', `/api/portfolio/paper/holdings/${rajhi.id}`, { qty: 40 });
    expect(r.body.paper!.cash).toBeCloseTo(30400 - 40 * price, 2);
    expect(r.body.holdings.find((h) => h.key === '1120')!.cost).toBeCloseTo(40 * price, 2);
    r = await send('DELETE', `/api/portfolio/paper/holdings/${rajhi.id}`);
    expect(r.body.paper!.cash).toBeCloseTo(30400, 2);
    // الرصيد لا يكفي
    r = await send('POST', '/api/portfolio/paper/holdings', { kind: 'stock', stockId: '1120', qty: 100000 });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('الرصيد الافتراضي لا يكفي: المتاح 30,400 ر.س');
    // النقد الافتراضي لا يُعدّل مباشرة
    const cashRow = (await get('paper')).holdings.find((h) => h.key === 'cash')!;
    expect((await send('PATCH', `/api/portfolio/paper/holdings/${cashRow.id}`, { qty: 1e9 })).status).toBe(422);
    expect((await send('POST', '/api/portfolio/paper/holdings', { kind: 'cash', qty: 1000 })).status).toBe(422);
  });

  it('الترتيب بين المحافظ التجريبية وإعادة الضبط', async () => {
    const other = { 'x-device-id': 'other-device-0004' };
    await get('paper', other);
    // جهاز ثانٍ يفتح محفظته التجريبية فيدخل الترتيب
    const p = await get('paper');
    expect(p.paper!.of).toBe(2);
    const r = await send('POST', '/api/portfolio/paper/reset');
    expect(r.body.holdings.map((h) => h.label)).toEqual(['ذهب عيار 24', 'البنك الأهلي السعودي', 'سابك', 'نقد افتراضي']);
    expect(r.body.paper!.cash).toBe(30400);
  });

  it('بلا معرّف جهاز تُعرض العينة دون حفظ، والتعديل يتطلب المعرّف', async () => {
    const p = await get('real', {});
    expect(p.holdings).toHaveLength(7);
    expect((await send('POST', '/api/portfolio/real/holdings', { kind: 'cash', qty: 10 }, {})).status).toBe(400);
  });

  it('ملاحظة الأسعار', async () => {
    const p = await get('real');
    expect(p.pricesNote).toMatch(/^الأسعار: الذهب والفضة بعد قرار الفيدرالي، والأسهم إغلاق \d+ \S+\. المحفظة والحساسيات عينة توضيحية، والنتائج تقديرية وليست توصية\.$/);
  });
});
