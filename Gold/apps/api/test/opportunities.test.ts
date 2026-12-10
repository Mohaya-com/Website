import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sentimentComposite, sentimentLabel, surpriseReactions, surpriseSteps, type OpportunitiesDTO } from '@meyar/core';
import { getJson, H, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

const get = (headers: Record<string, string> = H) => getJson<OpportunitiesDTO>(t.app, '/api/opportunities', headers);

describe('الفرص', () => {
  it('حالة السوق بعد صدمة الفائدة', async () => {
    const o = await get();
    expect(o.regime).toEqual({ kind: 'range', title: 'حالة سوق الذهب: تذبذب بعد صدمة الفائدة', note: 'إشارات الاتجاه أقل موثوقية الآن، وإشارات الارتداد من الدعم أقوى' });
  });

  it('رادار المفاجأة لبيان التضخم القادم', async () => {
    const r = (await get()).radar!;
    expect(r.eventId).toBe('cpi-2026-12-10');
    expect(r.when).toBe('اليوم 16:30');
    expect(r.options.map((x) => x.label)).toEqual(['0.1%', '0.2%', '0.3%', '0.4%', '0.5%']);
    expect(r.options[r.defaultIndex]!.label).toBe('0.4%');
    expect(r.footnote).toBe('متوسط حركة الساعة الأولى بعد مفاجآت مماثلة في السنوات الماضية. المتوقع للتضخم الأساسي +0.3%.');
    // الواجهة تحسب ردود الفعل من المعاملات نفسها
    const react = surpriseReactions(surpriseSteps(r.options[r.defaultIndex]!.value, r.expected, r.step), r.coefs, r.maxAbs);
    expect(react.map((x) => x.text)).toEqual(['−0.6%', '−1.1%', '+0.4%', '+0.3%']);
  });

  it('لا رادار بعد صدور البيان', async () => {
    const later = await testApp('2026-12-10T14:00:00Z');
    try {
      const o = await getJson<OpportunitiesDTO>(later.app, '/api/opportunities');
      expect(o.radar).toBeNull();
      expect(o.moves[0]!.eventId).not.toBe('cpi-2026-12-10');
    } finally {
      await later.close();
    }
  });

  it('الحركة المسعّرة لأقرب 3 أحداث', async () => {
    const o = await get();
    const { unusualRatio, barMaxPct, maxShown } = t.ctx.cfg.model.impliedMove;
    expect(o.moves).toHaveLength(maxShown);
    expect(o.moves.map((m) => [m.name, m.when, m.pct, m.unusual])).toEqual([
      ['مؤشر أسعار المستهلك CPI · نوفمبر', 'اليوم · 16:30', 1.2, true],
      ['محضر اجتماع الفيدرالي · ديسمبر', '30 ديسمبر · 22:00', 0.6, false],
      ['اجتماع الفيدرالي · قرار الفائدة', '27 يناير · 22:00', 1.9, true],
    ]);
    expect(unusualRatio).toBeGreaterThan(1);
    for (const m of o.moves) {
      expect(m.lo).toBeCloseTo(o.current! * (1 - m.pct / 100), 6);
      expect(m.hi).toBeCloseTo(o.current! * (1 + m.pct / 100), 6);
      expect(m.halfWidth).toBeCloseTo(Math.min(50, (m.pct / barMaxPct) * 50), 6);
    }
  });

  it('مناطق الدخول مرتبة حول السعر الحالي', async () => {
    const z = (await get()).zones;
    const i = z.findIndex((x) => x.kind === 'now');
    expect(z[i]).toMatchObject({ label: 'السعر الآن', price: 3724, sub: 'بعد قرار الفيدرالي', alertId: null });
    const above = z.slice(0, i);
    const below = z.slice(i + 1);
    expect(above.length).toBe(2);
    expect(below.length).toBe(3);
    for (const x of above) expect(x).toMatchObject({ kind: 'resistance', dir: 'up' });
    for (const x of below) expect(x).toMatchObject({ kind: 'support', dir: 'down' });
    const prices = z.map((x) => x.price);
    expect([...prices].sort((a, b) => b - a)).toEqual(prices);
    for (const x of [...above, ...below]) {
      expect(x.strength).toBeGreaterThanOrEqual(1);
      expect(x.distPct).toBeCloseTo(((x.price - 3724) / 3724) * 100, 6);
    }
  });

  it('جرس المنطقة ينشئ تنبيهاً سعرياً ويحذفه', async () => {
    const zone = (await get()).zones.find((x) => x.kind === 'resistance')!;
    const r = await t.app.inject({ method: 'POST', url: '/api/alerts', headers: H, payload: { metal: 'gold', dir: zone.dir, target: zone.price } });
    expect(r.statusCode).toBe(201);
    const id = r.json().id as string;
    const after = (await get()).zones.find((x) => x.key === zone.key)!;
    expect(after.alertId).toBe(id);
    // جهاز آخر لا يرى التنبيه
    expect((await get({ 'x-device-id': 'other-device-0002' })).zones.find((x) => x.key === zone.key)!.alertId).toBeNull();
    const alerts = await getJson(t.app, '/api/alerts', H);
    expect(alerts.alerts.some((a: { id: string; target: number }) => a.id === id && a.target === zone.price)).toBe(true);
    expect((await t.app.inject({ method: 'DELETE', url: `/api/alerts/${id}`, headers: H })).statusCode).toBe(204);
    expect((await get()).zones.find((x) => x.key === zone.key)!.alertId).toBeNull();
  });

  it('جدول الحساسية بلا عمود للذهب', async () => {
    const s = (await get()).sensitivity;
    expect(s.windowDays).toBe(90);
    expect(s.rows.map((r) => r.id)).toEqual(t.ctx.cfg.universe.sensitivityRows);
    for (const r of s.rows) {
      expect(Object.keys(r).sort()).toEqual(['dollar', 'id', 'name', 'oil', 'rates']);
      for (const v of [r.oil, r.rates, r.dollar]) {
        expect(v).not.toBeNull();
        expect(Math.abs(v!)).toBeLessThanOrEqual(1);
      }
    }
    const aramco = s.rows.find((r) => r.id === '2222')!;
    expect(Math.abs(aramco.oil!)).toBeGreaterThan(Math.abs(aramco.rates!));
  });

  it('المعنويات من الأوزان والإعداد ومراكز CFTC', async () => {
    const s = (await get()).sentiment;
    expect(s.items.map((i) => [i.name, i.value, i.dir])).toEqual([
      ['مشتريات البنوك المركزية', 'قوية', 1],
      ['تدفقات صناديق الذهب', 'خروج', -1],
      ['مراكز المضاربين', 'محايدة', 0],
    ]);
    const m = t.ctx.cfg.model.sentiment;
    const v = sentimentComposite(s.items.map((i) => ({ dir: i.dir, weight: m.weights[i.id]! })));
    expect(s.label).toBe(sentimentLabel(v, m.labels));
    expect(s.markerPct).toBe(54);
  });

  it('ملاحظة المصادر تذكر أن البيانات عينة', async () => {
    const o = await get();
    expect(o.sourcesNote.startsWith('المصادر في التطبيق الفعلي: ')).toBe(true);
    expect(o.sourcesNote).toContain('CFTC');
  });
});
