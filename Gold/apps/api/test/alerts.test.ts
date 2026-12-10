/** تكامل مسار التنبيهات: الإنشاء والتحقق، التقييم مع الأسعار اللحظية، الإشعار، ومنع التكرار. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AlertDTO, AlertsDTO, HomeDTO } from '@meyar/core';
import { notifyBus, type NotificationEvent } from '../src/services/bus';
import { alertEngineIdle } from '../src/services/alerts';
import { getJson, H, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

const post = (body: unknown, headers: Record<string, string> = H) => t.app.inject({ method: 'POST', url: '/api/alerts', headers, payload: body as object });
let clock = Date.parse('2026-12-09T21:00:00Z');
async function tick(metal: 'gold' | 'silver', price: number) {
  clock += 60_000;
  t.ctx.store.pushTick(metal, price, clock, 'test');
  await alertEngineIdle(t.ctx);
}

describe('تنبيهات الأسعار', () => {
  it('بدون جهاز: قائمة فارغة وتفضيلات افتراضية من الإعداد', async () => {
    const v = await getJson<AlertsDTO>(t.app, '/api/alerts');
    expect(v.alerts).toEqual([]);
    expect(v.prefs.map((p) => p.key)).toEqual(['before', 'release', 'spike', 'surprise', 'zone', 'picks', 'divs', 'morning']);
    expect(v.prefs[0]!.title).toBe('قبل الحدث بساعة');
    expect(v.prefs[2]!.sub).toBe('عند تغيّر يتجاوز 1% خلال ساعة');
    expect(v.prefs[7]!.sub).toBe('كل يوم الساعة 8:00 صباحاً');
    expect(v.activeCount).toBe(6);
    expect(v.quickPcts).toEqual([-2, -1, 1, 2]);
    expect(v.prices.gold).toBe(3724);
  });

  it('التحقق من المدخلات', async () => {
    expect((await post({ metal: 'gold', dir: 'up', target: 3800 }, {})).statusCode).toBe(400);
    expect((await post({ metal: 'gold', dir: 'up', target: 'x' })).statusCode).toBe(400);
    expect((await post({ metal: 'copper', dir: 'up', target: 3800 })).statusCode).toBe(400);
    const zero = await post({ metal: 'gold', dir: 'up', target: 0 });
    expect(zero.statusCode).toBe(422);
    expect(zero.json().error).toBe('أدخل سعراً صحيحاً بالدولار');
    const wrong = await post({ metal: 'gold', dir: 'up', target: 3700 });
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().error).toContain('اختر «تحت»');
    const wrong2 = await post({ metal: 'silver', dir: 'down', target: 46 });
    expect(wrong2.json().error).toContain('اختر «فوق»');
  });

  it('الإنشاء والإيقاف والحذف، ولا يصل جهاز آخر إلى تنبيهاتك', async () => {
    const r = await post({ metal: 'silver', dir: 'up', target: 47.004 });
    expect(r.statusCode).toBe(201);
    const a = r.json<AlertDTO>();
    expect(a).toMatchObject({ metal: 'silver', dir: 'up', target: 47, on: true, triggeredAt: null });
    expect(a.distancePct).toBeCloseTo(((47 - 45.06) / 45.06) * 100, 6);
    const other = { 'x-device-id': 'other-device-0002' };
    expect((await t.app.inject({ method: 'PATCH', url: `/api/alerts/${a.id}`, headers: other, payload: { on: false } })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'DELETE', url: `/api/alerts/${a.id}`, headers: other })).statusCode).toBe(404);
    const off = await t.app.inject({ method: 'PATCH', url: `/api/alerts/${a.id}`, headers: H, payload: { on: false } });
    expect(off.json<AlertDTO>().on).toBe(false);
    let v = await getJson<AlertsDTO>(t.app, '/api/alerts', H);
    expect(v.alerts).toHaveLength(1);
    expect(v.activeCount).toBe(6);
    expect((await t.app.inject({ method: 'DELETE', url: `/api/alerts/${a.id}`, headers: H })).statusCode).toBe(204);
    v = await getJson<AlertsDTO>(t.app, '/api/alerts', H);
    expect(v.alerts).toHaveLength(0);
  });

  it('مسار كامل: عبور السعر يطلق إشعاراً واحداً ويوقف التنبيه', async () => {
    const got: NotificationEvent[] = [];
    const off = notifyBus.on('test-device-0001', (n) => got.push(n));
    const unread0 = (await getJson<HomeDTO>(t.app, '/api/home', H)).unread;
    const a = (await post({ metal: 'gold', dir: 'up', target: 3730 })).json<AlertDTO>();
    const d = (await post({ metal: 'gold', dir: 'down', target: 3700 })).json<AlertDTO>();

    await tick('gold', 3728);
    expect(got).toHaveLength(0);
    await tick('gold', 3731.5);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ kind: 'price', title: 'الذهب فوق $3,730', body: 'تحقق تنبيهك: السعر الآن $3,732', url: '/alerts' });
    let v = await getJson<AlertsDTO>(t.app, '/api/alerts', H);
    const fired = v.alerts.find((x) => x.id === a.id)!;
    expect(fired.on).toBe(false);
    expect(fired.triggeredPrice).toBe(3731.5);
    expect(fired.triggeredAt).not.toBeNull();
    expect((await getJson<HomeDTO>(t.app, '/api/home', H)).unread).toBe(unread0 + 1);

    // لا تكرار عند بقاء السعر فوق الهدف
    await tick('gold', 3740);
    expect(got).toHaveLength(1);

    // تنبيه الهبوط
    await tick('gold', 3699);
    expect(got).toHaveLength(2);
    expect(got[1]!.title).toBe('الذهب تحت $3,700');

    // إعادة التفعيل تبدأ من السعر الحالي: لا يُطلق فوراً رغم أن السعر تحت 3730
    const re = await t.app.inject({ method: 'PATCH', url: `/api/alerts/${a.id}`, headers: H, payload: { on: true } });
    expect(re.json<AlertDTO>()).toMatchObject({ on: true, triggeredAt: null });
    await tick('gold', 3720);
    expect(got).toHaveLength(2);
    await tick('gold', 3730);
    expect(got).toHaveLength(3);

    // تنبيه الفضة لا يتأثر بأسعار الذهب
    const s = (await post({ metal: 'silver', dir: 'down', target: 44 })).json<AlertDTO>();
    await tick('gold', 3600);
    v = await getJson<AlertsDTO>(t.app, '/api/alerts', H);
    expect(v.alerts.find((x) => x.id === s.id)!.on).toBe(true);
    await tick('silver', 43.9);
    expect(got.at(-1)!.title).toBe('الفضة تحت $44.00');
    off();
    expect(d.id).toBeTruthy();
  });

  it('تفضيلات تنبيهات الأحداث تُحفظ لكل جهاز', async () => {
    const r = await t.app.inject({ method: 'PUT', url: '/api/alert-prefs/morning', headers: H, payload: { on: true } });
    expect(r.statusCode).toBe(200);
    expect(r.json().prefs.find((p: { key: string }) => p.key === 'morning').on).toBe(true);
    const r2 = await t.app.inject({ method: 'PUT', url: '/api/alert-prefs/before', headers: H, payload: { on: false } });
    expect(r2.json().prefs.find((p: { key: string }) => p.key === 'before').on).toBe(false);
    const v = await getJson<AlertsDTO>(t.app, '/api/alerts', H);
    expect(v.prefs.filter((p) => p.on).map((p) => p.key)).toEqual(['release', 'spike', 'surprise', 'zone', 'picks', 'morning']);
    expect((await t.app.inject({ method: 'PUT', url: '/api/alert-prefs/nope', headers: H, payload: { on: true } })).statusCode).toBe(404);
    // جهاز آخر يرى القيم الافتراضية
    const o = await getJson<AlertsDTO>(t.app, '/api/alerts', { 'x-device-id': 'other-device-0002' });
    expect(o.prefs.find((p) => p.key === 'before')!.on).toBe(true);
  });
});
