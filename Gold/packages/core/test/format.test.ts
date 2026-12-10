import { describe, expect, it } from 'vitest';
import { countdown, fmtHeaderDate, fmtNum, fmtTime, fmtUtcTime, pct, signed, zonedParts, zonedToUtc, axisLabel, fmtRelativeShort, fmtCountdownClock, MINUS } from '../src';

describe('تنسيق الأرقام', () => {
  it('أرقام لاتينية بفواصل الآلاف', () => {
    expect(fmtNum(3724.4)).toBe('3,724');
    expect(fmtNum(45.632, 2)).toBe('45.63');
  });
  it('الإشارة السالبة بحرف الطرح الطباعي', () => {
    expect(pct(-1.25)).toBe(MINUS + '1.3%');
    expect(pct(0.84)).toBe('+0.8%');
    expect(signed(-12, 0)).toBe(MINUS + '12');
  });
});

describe('توقيت الرياض', () => {
  const at = new Date('2026-12-10T13:30:00Z');
  it('الرياض = UTC+3 دائماً', () => {
    expect(fmtTime(at)).toBe('16:30');
    expect(fmtUtcTime(at)).toBe('13:30 UTC');
  });
  it('ترويسة الشاشة الرئيسية بالعربية', () => {
    expect(fmtHeaderDate(new Date('2026-12-09T21:00:00Z'))).toBe('الخميس 10 ديسمبر · 00:00 الرياض');
  });
  it('تحويل توقيت نيويورك إلى UTC مع التوقيت الصيفي', () => {
    // شتاءً: EST = UTC−5
    expect(zonedToUtc(2026, 12, 10, 8, 30, 'America/New_York').toISOString()).toBe('2026-12-10T13:30:00.000Z');
    // صيفاً: EDT = UTC−4
    expect(zonedToUtc(2026, 7, 15, 8, 30, 'America/New_York').toISOString()).toBe('2026-07-15T12:30:00.000Z');
  });
  it('مكونات التاريخ بتوقيت الرياض تعبر منتصف الليل', () => {
    const p = zonedParts(new Date('2026-12-09T22:15:00Z'));
    expect([p.day, p.hour, p.minute, p.weekday]).toEqual([10, 1, 15, 4]);
  });
  it('تسميات المحور', () => {
    expect(axisLabel('2026-12-10T13:30:00Z', 'time')).toBe('16:30');
    expect(axisLabel('2026-12-10T13:30:00Z', 'dayMonth')).toBe('10 ديس');
  });
});

describe('العد التنازلي', () => {
  it('يقسم المدة إلى أيام وساعات ودقائق وثوانٍ', () => {
    expect(countdown(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000)).toEqual({ d: 2, h: 3, m: 4, s: 5 });
    expect(countdown(-5000)).toEqual({ d: 0, h: 0, m: 0, s: 0 });
    expect(fmtRelativeShort((16 * 60 + 29) * 60000)).toBe('بعد 16 س 29 د');
    expect(fmtCountdownClock(((16 * 60 + 29) * 60 + 41) * 1000)).toBe('16:29:41');
    expect(fmtCountdownClock(((16 * 60 + 29) * 60 + 41) * 1000, false)).toBe('16:29');
    expect(fmtCountdownClock((26 * 60 + 5) * 60000 + 9000)).toBe('26:05:09');
    expect(fmtCountdownClock(-5000)).toBe('00:00:00');
  });
});
