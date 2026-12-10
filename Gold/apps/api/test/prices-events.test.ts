import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EventsDTO, HistoryDTO, HomeDTO, LiveDTO } from '@meyar/core';
import { resultSummary, type CalendarEvent } from '../src/services/events';
import { getJson, H, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

describe('الأسعار', () => {
  it('السعر الحي والنسبة', async () => {
    const l = await getJson<LiveDTO>(t.app, '/api/live');
    expect(l.mode).toBe('fixture');
    expect(l.gold?.price).toBe(3724);
    expect(l.ratio!.toFixed(1)).toBe('82.6');
    expect(l.source.name).toBe('عينة توضيحية');
  });
  it('رسم اليوم: 24 نقطة ومؤشر قرار الفيدرالي', async () => {
    const h = await getJson<HistoryDTO>(t.app, '/api/history?metal=gold&tf=day');
    expect(h.values).toHaveLength(24);
    expect(h.xLabels).toEqual(['01:00', '07:00', '13:00', '19:00', '00:00']);
    expect(h.event).toEqual({ index: 21, label: 'قرار الفيدرالي' });
    expect(h.last).toBe(3724);
    expect(h.high).toBeGreaterThanOrEqual(h.last);
  });
  it('كل الفترات لكل معدن', async () => {
    for (const metal of ['gold', 'silver']) {
      for (const [tf, n] of [['hour', 13], ['day', 24], ['week', 7], ['month', 17], ['year', 13]] as const) {
        const h = await getJson<HistoryDTO>(t.app, `/api/history?metal=${metal}&tf=${tf}`);
        expect(h.values).toHaveLength(n);
        expect(h.xLabels).toHaveLength(5);
        if (tf === 'year') expect(h.event).toBeNull();
      }
    }
  });
  it('الأسبوع يلتقط قرار الفيدرالي والشهر كذلك', async () => {
    const w = await getJson<HistoryDTO>(t.app, '/api/history?metal=gold&tf=week');
    expect(w.event?.label).toBe('قرار الفيدرالي');
    expect(w.xLabels.at(-1)).toBe('10 ديس');
  });
  it('مدخلات غير صالحة', async () => {
    const r = await t.app.inject({ url: '/api/history?metal=copper&tf=day' });
    expect(r.statusCode).toBe(400);
  });
  it('الرئيسية: التاريخ والبطاقة والمستويات', async () => {
    const h = await getJson<HomeDTO>(t.app, '/api/home', H);
    expect(h.headerDate).toBe('الخميس 10 ديسمبر · 00:00 الرياض');
    expect(h.banner?.title).toBe('الفيدرالي رفع الفائدة إلى 4.00–4.25%');
    expect(h.banner?.text).toBe('الذهب هبط 1.6% خلال دقائق من القرار');
    expect(h.levels.gold.resistance!.price).toBeGreaterThan(3724);
    expect(h.levels.gold.support!.price).toBeLessThan(3724);
    expect(h.unread).toBe(0);
  });
  it('نص أثر النتيجة: "من القرار" للفيدرالي و"من الصدور" للبيانات', () => {
    const ev = (type: string, short: string) =>
      ({ type, short, goldMovePct: -0.4, rows: [{ k: 'الفعلي', v: '0.3%' }, { k: 'أثره على الذهب', v: 'هبط 0.4% خلال دقائق' }] }) as unknown as CalendarEvent;
    expect(resultSummary(ev('cpi', 'التضخم CPI'))).toEqual({ title: 'التضخم CPI: صدرت النتيجة', text: 'الذهب هبط 0.4% خلال دقائق من الصدور' });
    expect(resultSummary(ev('fomc', 'الفيدرالي')).text).toBe('الذهب هبط 0.4% خلال دقائق من القرار');
  });
});

describe('الأحداث', () => {
  it('القادمة بالترتيب وأولها التضخم، وما صدر مؤخراً قرار الفيدرالي', async () => {
    const e = await getJson<EventsDTO>(t.app, '/api/events', H);
    expect(e.upcoming.map((x) => x.type)).toEqual(['cpi', 'minutes', 'fomc']);
    const cpi = e.upcoming[0]!;
    expect(cpi.title).toBe('مؤشر أسعار المستهلك CPI · نوفمبر');
    expect([cpi.day, cpi.month, cpi.when, cpi.whenUtc]).toEqual(['10', 'ديسمبر', 'الخميس · 16:30', '13:30 UTC']);
    expect(cpi.rows[0]).toEqual({ k: 'المؤشر العام · شهري (المتوقع)', v: '−0.1%' });
    expect(cpi.rows[2]).toEqual({ k: 'الأساسي · القراءة السابقة', v: '+0.3%' });
    expect(cpi.rows[3]).toEqual({ k: 'يصدر بعد قرار الفائدة بـ', v: '18 ساعة تقريباً' });
    expect(cpi.pricedMovePct).toBe(1.2);
    expect(cpi.unusual).toBe(true);
    const minutes = e.upcoming[1]!;
    expect([minutes.day, minutes.when, minutes.pricedMovePct, minutes.unusual]).toEqual(['30', 'الأربعاء · 22:00', 0.6, false]);
    const fomc = e.upcoming[2]!;
    expect(fomc.rows.map((r) => r.v)).toEqual(['4.00–4.25%', 'رفعتان في 2027', '22:00 الرياض', '22:30 الرياض']);
    expect(fomc.scenarios[0]!.name).toBe('رفع ربع نقطة');
    const past = e.past[0]!;
    expect(past.title).toBe('قرار الفيدرالي · ديسمبر');
    expect(past.rows.map((r) => r.v)).toEqual(['رفع 0.25%', 'رفع إلى 4.00–4.25%', '12–0 بالإجماع', '−1.6% خلال دقائق']);
  });
  it('التذكير: تفعيل وإلغاء ويُحفظ في القاعدة', async () => {
    const on = await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', headers: H, payload: { on: true } });
    expect(on.json().reminders).toEqual(['cpi-2026-12-10']);
    expect((await getJson<EventsDTO>(t.app, '/api/events', H)).reminders).toEqual(['cpi-2026-12-10']);
    const off = await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', headers: H, payload: { on: false } });
    expect(off.json().reminders).toEqual([]);
    expect((await t.app.inject({ method: 'PUT', url: '/api/reminders/nope', headers: H, payload: { on: true } })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'PUT', url: '/api/reminders/cpi-2026-12-10', payload: { on: true } })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'PUT', url: '/api/reminders/fomc-2026-12-09', headers: H, payload: { on: true } })).statusCode).toBe(409);
  });
});
