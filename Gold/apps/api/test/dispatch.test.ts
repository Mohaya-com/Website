/**
 * تكامل موزّع التنبيهات: تفضيلات كل جهاز، التذكيرات، منع التكرار، الصدور والمفاجأة، الحركة الحادة،
 * المناطق، قائمة الأسهم، الملخص الصباحي، التوزيعات، صندوق الإشعارات، Web Push، وثبات سجل الإشارات.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { HomeDTO, NotificationsDTO, TrackRecordDTO } from '@meyar/core';
import { devices, eventReminders, holdings, notifications, pushSubscriptions, signals } from '../src/db/schema';
import { alertEngineIdle } from '../src/services/alerts';
import { ensureDevice } from '../src/services/devices';
import { INFO_LABEL, runDispatch, zoneLevels } from '../src/services/dispatch';
import { startPush, type PushTarget } from '../src/services/push';
import { loadSignals, syncSignals, trackSignals } from '../src/services/signals';
import { backtest } from '../src/services/model';
import { getJson, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeEach(async () => {
  t = await testApp();
});
afterEach(async () => t.close());

const A = 'device-aaaa-0001';
const B = 'device-bbbb-0002';
const hdr = (d: string) => ({ 'x-device-id': d });
const pref = (d: string, key: string, on: boolean) => t.app.inject({ method: 'PUT', url: `/api/alert-prefs/${key}`, headers: hdr(d), payload: { on } });
const notes = async (d: string) => (await t.ctx.db.select().from(notifications).where(eq(notifications.deviceId, d))).sort((x, y) => +x.createdAt - +y.createdAt);
const kinds = async (d: string) => (await notes(d)).map((n) => n.kind);

describe('تفضيلات الأحداث والبث', () => {
  it('صدور قرار الفيدرالي يصل لمن فعّل التفضيل فقط، ومرة واحدة', async () => {
    await ensureDevice(t.ctx, A);
    await pref(B, 'release', false);
    expect(await runDispatch(t.ctx)).toBe(1);
    const [n] = await notes(A);
    expect(n).toMatchObject({ kind: 'release', dedupeKey: 'event:fomc-2026-12-09:release', title: 'الفيدرالي رفع الفائدة إلى 4.00–4.25%', url: '/events' });
    expect(n!.body).toBe('الذهب هبط 1.6% خلال دقائق من القرار');
    expect(await notes(B)).toEqual([]);
    // الدورة التالية لا تكرر
    expect(await runDispatch(t.ctx)).toBe(0);
    expect(await notes(A)).toHaveLength(1);
  });

  it('لا يصل للأجهزة غير النشطة منذ activeDeviceDays', async () => {
    const old = new Date(t.ctx.clock.now() - (t.ctx.cfg.app.alerts.activeDeviceDays + 1) * 86400_000);
    await t.ctx.db.insert(devices).values({ id: A, createdAt: old, lastSeenAt: old });
    expect(await runDispatch(t.ctx)).toBe(0);
  });

  it('خارج نافذة الصدور لا يُرسل شيء', async () => {
    await ensureDevice(t.ctx, A);
    t.clock.set(Date.parse('2026-12-09T19:00:00Z') + (t.ctx.cfg.app.alerts.releaseDelayMinutes - 1) * 60_000);
    expect(await runDispatch(t.ctx)).toBe(0);
    t.clock.set(Date.parse('2026-12-09T19:00:00Z') + (t.ctx.cfg.app.alerts.releaseWindowMinutes + 1) * 60_000);
    expect(await runDispatch(t.ctx)).toBe(0);
  });

  it('حين لا يؤكد المصدر القرار بعد يكون العنوان محايداً', async () => {
    await ensureDevice(t.ctx, A);
    t.ctx.store.update((s) => {
      s.macro.fedTarget = s.macro.fedTarget.slice(0, -1);
      s.macro.fedAsOf = '2026-12-09';
    });
    await runDispatch(t.ctx);
    const [n] = await notes(A);
    expect(n!.title).toBe('قرار الفيدرالي: صدرت النتيجة');
  });
});

describe('قبل الحدث والتذكيرات', () => {
  const CPI_AT = Date.parse('2026-12-10T13:30:00Z');

  it('التذكير وتنبيه "قبل الحدث" العام يشتركان في مفتاح واحد: إشعار واحد فقط', async () => {
    const r = await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', headers: hdr(A), payload: { on: true } });
    expect(r.statusCode).toBe(200);
    t.clock.set(CPI_AT - 30 * 60_000);
    await runDispatch(t.ctx);
    const ns = (await notes(A)).filter((n) => n.kind === 'before');
    expect(ns).toHaveLength(1);
    expect(ns[0]!.dedupeKey).toBe('event:cpi-2026-12-10:before');
    expect(ns[0]!.title).toMatch(/بعد 30 دقيقة$/);
    expect(ns[0]!.body).toContain('الساعة 16:30 بتوقيت الرياض (13:30 UTC)');
    const [rem] = await t.ctx.db.select().from(eventReminders).where(eq(eventReminders.deviceId, A));
    expect(rem!.sentAt).not.toBeNull();
    await runDispatch(t.ctx);
    expect((await notes(A)).filter((n) => n.kind === 'before')).toHaveLength(1);
  });

  it('التذكير الصريح يصل حتى مع إيقاف تنبيه "قبل الحدث" العام', async () => {
    await pref(A, 'before', false);
    await pref(B, 'before', false);
    await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', headers: hdr(A), payload: { on: true } });
    t.clock.set(CPI_AT - 60 * 60_000);
    await runDispatch(t.ctx);
    expect(await kinds(A)).toContain('before');
    expect(await kinds(B)).not.toContain('before');
    expect((await notes(A)).find((n) => n.kind === 'before')!.title).toMatch(/بعد ساعة$/);
  });

  it('تذكير حدث صدر قبل أن تحين الدورة لا يُرسل متأخراً لكنه يُعلَّم', async () => {
    await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', headers: hdr(A), payload: { on: true } });
    await pref(A, 'release', false);
    t.clock.set(CPI_AT + 5 * 60_000);
    await runDispatch(t.ctx);
    expect(await kinds(A)).not.toContain('before');
    const [rem] = await t.ctx.db.select().from(eventReminders).where(eq(eventReminders.deviceId, A));
    expect(rem!.sentAt).not.toBeNull();
  });
});

describe('الصدور والمفاجأة في البيانات', () => {
  it('قراءة التضخم أعلى من المتوقع بـ surpriseAbs فأكثر: إشعار صدور وإشعار مفاجأة', async () => {
    await ensureDevice(t.ctx, A);
    await pref(B, 'surprise', false);
    const rel = (t.ctx.cfg.events.cpi.releases as { date: string; actual?: unknown }[]).find((r) => r.date === '2026-12-10')!;
    rel.actual = { headlineMoM: 0.2, coreMoM: 0.6 };
    t.clock.set(Date.parse('2026-12-10T13:30:00Z') + 15 * 60_000);
    await runDispatch(t.ctx);
    const ns = await notes(A);
    const release = ns.find((n) => n.kind === 'release')!;
    expect(release.title).toBe('مؤشر أسعار المستهلك CPI: صدرت النتيجة');
    expect(release.body).toMatch(/^الأساسي \+0\.6% مقابل \+0\.3% متوقع · /);
    const surprise = ns.find((n) => n.kind === 'surprise')!;
    expect(surprise.title).toBe('مفاجأة في مؤشر أسعار المستهلك CPI: الأساسي +0.6% مقابل +0.3% متوقع');
    expect(surprise.body).toMatch(/^أعلى من المتوقع بـ 0\.3 نقطة/);
    expect(await kinds(B)).toEqual(['release']);
  });

  it('قراءة قريبة من المتوقع لا تُعد مفاجأة', async () => {
    await ensureDevice(t.ctx, A);
    const rel = (t.ctx.cfg.events.cpi.releases as { date: string; actual?: unknown }[]).find((r) => r.date === '2026-12-10')!;
    rel.actual = { headlineMoM: 0, coreMoM: 0.4 };
    t.clock.set(Date.parse('2026-12-10T13:30:00Z') + 15 * 60_000);
    await runDispatch(t.ctx);
    expect(await kinds(A)).toEqual(['release']);
  });
});

describe('الحركة الحادة والمناطق', () => {
  it('حركة تتجاوز spikePct خلال النافذة: إشعار واحد ثم فترة تهدئة', async () => {
    await ensureDevice(t.ctx, A);
    await pref(A, 'release', false);
    await pref(A, 'zone', false);
    const now = t.ctx.clock.now();
    const base = t.ctx.store.get().spot.gold!.price;
    t.clock.set(now + 60_000);
    t.ctx.store.pushTick('gold', base * 1.015, now + 60_000, 'test');
    await runDispatch(t.ctx);
    const [n] = await notes(A);
    expect(n!.kind).toBe('spike');
    expect(n!.title).toMatch(/^الذهب صعد 1\.\d% خلال ساعة$/);
    expect(n!.body).toMatch(/^السعر الآن \$3,7\d\d · كان \$3,7\d\d$/);
    // حركة إضافية داخل النافذة نفسها لا تكرر
    t.clock.set(now + 10 * 60_000);
    t.ctx.store.pushTick('gold', base * 1.03, now + 10 * 60_000, 'test');
    await runDispatch(t.ctx);
    expect(await kinds(A)).toEqual(['spike']);
  });

  it('حركة أقل من العتبة لا تُرسل', async () => {
    await ensureDevice(t.ctx, A);
    await pref(A, 'release', false);
    const now = t.ctx.clock.now();
    t.clock.set(now + 60_000);
    t.ctx.store.pushTick('gold', t.ctx.store.get().spot.gold!.price * 1.004, now + 60_000, 'test');
    await runDispatch(t.ctx);
    expect(await notes(A)).toEqual([]);
  });

  it('دخول منطقة دعم قوي: إشعار يحمل "تحليل آلي لأغراض المعلومات"', async () => {
    await ensureDevice(t.ctx, A);
    await pref(A, 'release', false);
    await pref(A, 'spike', false);
    const strong = zoneLevels(t.ctx).find((l) => l.kind === 'support')!;
    const now = t.ctx.clock.now() + 60_000;
    t.clock.set(now);
    t.ctx.store.pushTick('gold', strong.price * 1.001, now, 'test');
    await runDispatch(t.ctx);
    const z = (await notes(A)).filter((n) => n.kind === 'zone');
    expect(z.length).toBeGreaterThanOrEqual(1);
    expect(z[0]!.body).toContain(INFO_LABEL);
    expect(z[0]!.body).toContain('منطقة الشراء');
    expect(z[0]!.url).toBe('/opportunities');
    await runDispatch(t.ctx);
    expect((await notes(A)).filter((n) => n.kind === 'zone')).toHaveLength(z.length);
  });
});

describe('الأسهم والملخص والتوزيعات', () => {
  it('قائمة الأسهم قبل افتتاح تداول: أسماء من الترتيب الآلي دون أي ذكر للذهب', async () => {
    await ensureDevice(t.ctx, A);
    t.clock.set('2026-12-10T06:40:00Z'); // 09:40 الرياض، الخميس
    await runDispatch(t.ctx);
    const p = (await notes(A)).find((n) => n.kind === 'picks')!;
    expect(p.title).toBe('قائمة تداول السعودية اليوم · تفتح 10:00');
    expect(p.body).toContain(INFO_LABEL);
    expect(p.body).not.toMatch(/الذهب|الفضة/);
    expect(p.url).toBe('/stocks');
    // يوم الجمعة لا تداول
    t.clock.set('2026-12-11T06:40:00Z');
    await runDispatch(t.ctx);
    expect((await notes(A)).filter((n) => n.kind === 'picks')).toHaveLength(1);
  });

  it('الملخص الصباحي لمن فعّله فقط، في وقته', async () => {
    await pref(A, 'morning', true);
    await ensureDevice(t.ctx, B);
    t.clock.set('2026-12-10T05:10:00Z'); // 08:10 الرياض
    await runDispatch(t.ctx);
    const m = (await notes(A)).find((n) => n.kind === 'morning')!;
    expect(m.title).toBe('ملخص الصباح');
    expect(m.body).toMatch(/^الذهب \$3,724 \([+−-]?[\d.]+%\) · الفضة \$/);
    expect(m.body).toContain('اليوم: مؤشر أسعار المستهلك CPI 16:30');
    expect(await kinds(B)).not.toContain('morning');
  });

  it('التوزيعات تصل لمن يحمل السهم وفعّل التفضيل', async () => {
    await pref(A, 'divs', true);
    await pref(B, 'divs', true);
    t.ctx.cfg.corporate.dividends.push({ stock: '1120', amount: 1.25, currency: 'SAR', announced: '2026-12-08', note: 'الأحقية 20 ديسمبر' } as never);
    await t.ctx.db.insert(holdings).values({ deviceId: A, mode: 'real', key: 's-1120', label: 'الراجحي', category: 'stocks', asset: { type: 'stock', id: '1120' }, qty: 10, qtyLabel: '10 أسهم', cost: 900 });
    await runDispatch(t.ctx);
    const d = (await notes(A)).find((n) => n.kind === 'divs')!;
    expect(d.title).toBe('الراجحي · توزيع نقدي 1.25 ريال للسهم');
    expect(d.body).toBe('أُعلن 8 ديسمبر · الأحقية 20 ديسمبر');
    expect(await kinds(B)).not.toContain('divs');
  });
});

describe('صندوق الإشعارات', () => {
  it('القائمة، غير المقروء، والتعليم كمقروء (محدد ثم الكل)', async () => {
    await ensureDevice(t.ctx, A);
    t.ctx.store.update(() => {});
    await runDispatch(t.ctx);
    t.clock.set('2026-12-10T06:40:00Z');
    await runDispatch(t.ctx);
    let box = await getJson<NotificationsDTO>(t.app, '/api/notifications', hdr(A));
    expect(box.items.length).toBe(2);
    expect(box.unread).toBe(2);
    expect(box.items[0]!.kind).toBe('picks');
    expect(box.items.every((i) => !i.read)).toBe(true);
    expect((await getJson<HomeDTO>(t.app, '/api/home', hdr(A))).unread).toBe(2);

    const one = await t.app.inject({ method: 'POST', url: '/api/notifications/read', headers: hdr(A), payload: { ids: [box.items[1]!.id, 'not-an-id'] } });
    expect(one.json()).toEqual({ unread: 1 });
    box = await getJson<NotificationsDTO>(t.app, '/api/notifications', hdr(A));
    expect(box.items.map((i) => i.read)).toEqual([false, true]);

    const all = await t.app.inject({ method: 'POST', url: '/api/notifications/read', headers: hdr(A), payload: {} });
    expect(all.json()).toEqual({ unread: 0 });
    expect((await getJson<HomeDTO>(t.app, '/api/home', hdr(A))).unread).toBe(0);
    // جهاز آخر لا يرى إشعارات غيره ولا يعلّمها
    expect((await getJson<NotificationsDTO>(t.app, '/api/notifications', hdr(B))).items).toEqual([]);
    expect((await t.app.inject({ method: 'POST', url: '/api/notifications/read', payload: {} })).statusCode).toBe(400);
  });

  it('حذف الإشعارات الأقدم من inboxKeepDays', async () => {
    await ensureDevice(t.ctx, A);
    const old = new Date(t.ctx.clock.now() - (t.ctx.cfg.app.alerts.inboxKeepDays + 1) * 86400_000);
    await t.ctx.db.insert(notifications).values({ deviceId: A, kind: 'price', title: 'قديم', body: '', createdAt: old });
    await runDispatch(t.ctx);
    expect((await notes(A)).map((n) => n.title)).not.toContain('قديم');
  });
});

describe('Web Push', () => {
  const sub = (n: number) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: 'BPx1a2b3c4d5e6f7g8h9', auth: 'a1b2c3d4e5f6' } });

  it('بدون مفاتيح VAPID: المفتاح فارغ والاشتراك مرفوض', async () => {
    expect((await getJson(t.app, '/api/push/key')).key).toBeNull();
    const r = await t.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: hdr(A), payload: sub(1) });
    expect(r.statusCode).toBe(503);
  });

  it('الاشتراك، الإرسال مع الإشعار، وحذف الاشتراك المنتهي (410)', async () => {
    t.ctx.vapid = { publicKey: 'BPublicKeyForTests', privateKey: 'private', subject: 'mailto:test@example.com' };
    const sent: { sub: PushTarget; payload: Record<string, unknown>; TTL: number }[] = [];
    const stop = startPush(t.ctx, {
      send: async (s, payload, o) => {
        if (s.endpoint.endsWith('/2')) throw Object.assign(new Error('gone'), { statusCode: 410 });
        sent.push({ sub: s, payload: JSON.parse(payload), TTL: o.TTL });
      },
    })!;
    expect((await getJson(t.app, '/api/push/key')).key).toBe('BPublicKeyForTests');
    expect((await getJson(t.app, '/api/alerts', hdr(A))).pushKey).toBe('BPublicKeyForTests');
    for (const n of [1, 2]) expect((await t.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: hdr(A), payload: sub(n) })).statusCode).toBe(201);
    // عناوين غير https أو مفاتيح غير صالحة مرفوضة
    expect((await t.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: hdr(A), payload: { ...sub(3), endpoint: 'http://x.example/1' } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: hdr(A), payload: { ...sub(3), keys: { p256dh: '<script>', auth: 'x' } } })).statusCode).toBe(400);

    // تنبيه سعري يتحقق ← إشعار ← Push
    const target = Math.round(t.ctx.store.get().spot.gold!.price + 5);
    expect((await t.app.inject({ method: 'POST', url: '/api/alerts', headers: hdr(A), payload: { metal: 'gold', dir: 'up', target } })).statusCode).toBe(201);
    t.ctx.store.pushTick('gold', target + 2, t.ctx.clock.now() + 1000, 'test');
    await alertEngineIdle(t.ctx);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.sub.endpoint).toBe('https://push.example.com/send/1');
    expect(sent[0]!.payload).toMatchObject({ kind: 'price', url: '/alerts', title: `الذهب فوق $${target.toLocaleString('en-US')}` });
    expect(sent[0]!.TTL).toBe(t.ctx.cfg.app.alerts.pushTtlMinutes * 60);
    const left = await t.ctx.db.select().from(pushSubscriptions);
    expect(left.map((s) => s.endpoint)).toEqual(['https://push.example.com/send/1']);

    // إلغاء الاشتراك من جهاز آخر لا يؤثر، ومن الجهاز نفسه يحذفه
    await t.app.inject({ method: 'DELETE', url: '/api/push/subscribe', headers: hdr(B), payload: { endpoint: sub(1).endpoint } });
    expect(await t.ctx.db.select().from(pushSubscriptions)).toHaveLength(1);
    expect((await t.app.inject({ method: 'DELETE', url: '/api/push/subscribe', headers: hdr(A), payload: { endpoint: sub(1).endpoint } })).statusCode).toBe(204);
    expect(await t.ctx.db.select().from(pushSubscriptions)).toHaveLength(0);
    stop();
  });

  it('يُبقي أحدث pushMaxPerDevice اشتراكات لكل جهاز', async () => {
    t.ctx.vapid = { publicKey: 'BPublicKeyForTests', privateKey: 'private', subject: 'mailto:test@example.com' };
    const max = t.ctx.cfg.app.alerts.pushMaxPerDevice;
    for (let n = 0; n < max + 2; n++) {
      t.clock.advance(1000);
      await t.app.inject({ method: 'POST', url: '/api/push/subscribe', headers: hdr(A), payload: sub(n) });
    }
    const rows = await t.ctx.db.select().from(pushSubscriptions);
    expect(rows).toHaveLength(max);
    expect(rows.map((r) => r.endpoint)).not.toContain(sub(0).endpoint);
  });
});

describe('سجل الإشارات الحية', () => {
  beforeEach(() => {
    // نقدّم تاريخ الإطلاق كي تصبح إشارات الأشهر الأخيرة في العينة "حية"
    t.ctx.cfg.app.launchDate = '2026-09-01';
    t.ctx.store.update(() => {});
  });

  it('تُحفظ مرة واحدة ولا يغيّرها إعادة الحساب بقواعد مختلفة', async () => {
    const fresh = await syncSignals(t.ctx);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((s) => s.issuedAt >= '2026-09-01')).toBe(true);
    const rows = await t.ctx.db.select().from(signals);
    expect(rows).toHaveLength(fresh.length);
    const first = rows.find((r) => r.id === fresh[0]!.id)!;

    // تغيير القواعد يغير الحساب الرجعي، لكن المحفوظ يبقى كما صدر
    t.ctx.cfg.model.signals.stopAtr *= 2;
    t.ctx.store.update(() => {});
    const recomputed = backtest(t.ctx).find((s) => s.id === first.id);
    expect(recomputed?.stop).not.toBe(first.stop);
    expect(await syncSignals(t.ctx)).toEqual(expect.not.arrayContaining([expect.objectContaining({ id: first.id })]));
    const after = (await t.ctx.db.select().from(signals).where(eq(signals.id, first.id)))[0]!;
    expect(after.stop).toBe(first.stop);
    expect(after.issuedAt.toISOString()).toBe(first.issuedAt.toISOString());
    expect(trackSignals(t.ctx).find((s) => s.id === first.id)!.stop).toBe(first.stop);

    const view = await getJson<TrackRecordDTO>(t.app, '/api/track-record');
    expect(view.signals.some((s) => s.source === 'live')).toBe(true);
  });

  it('نتيجة الخروج تُكمَّل مرة واحدة عند اكتمالها', async () => {
    await syncSignals(t.ctx);
    const closed = (await t.ctx.db.select().from(signals)).find((r) => r.exitAt !== null)!;
    await t.ctx.db.update(signals).set({ exitAt: null, exitPrice: null, returnPct: null, exitReason: null }).where(eq(signals.id, closed.id));
    await loadSignals(t.ctx);
    expect(trackSignals(t.ctx).find((s) => s.id === closed.id)!.returnPct).toBeNull();
    await syncSignals(t.ctx);
    const [row] = await t.ctx.db.select().from(signals).where(eq(signals.id, closed.id));
    expect(row!.exitAt?.toISOString()).toBe(closed.exitAt!.toISOString());
    expect(row!.returnPct).toBe(closed.returnPct);
    expect(trackSignals(t.ctx).find((s) => s.id === closed.id)!.returnPct).toBe(closed.returnPct);
  });

  it('الإشارات الجديدة تصل كإشعار تحت "دخول منطقة" مع وسم التحليل الآلي', async () => {
    await ensureDevice(t.ctx, A);
    await pref(B, 'zone', false);
    t.ctx.cfg.app.alerts.newSignalHours = 24 * 365;
    await runDispatch(t.ctx);
    const s = (await notes(A)).filter((n) => n.dedupeKey?.startsWith('signal:'));
    expect(s.length).toBe((await t.ctx.db.select().from(signals)).length);
    expect(s.every((n) => n.kind === 'zone' && n.body.includes(INFO_LABEL) && /^إشارة (شراء|بيع) آلية · (الذهب|الفضة)$/.test(n.title))).toBe(true);
    expect((await notes(B)).filter((n) => n.dedupeKey?.startsWith('signal:'))).toEqual([]);
    // لا تُعاد في الدورة التالية
    t.ctx.store.update(() => {});
    await runDispatch(t.ctx);
    expect((await notes(A)).filter((n) => n.dedupeKey?.startsWith('signal:'))).toHaveLength(s.length);
  });
});
