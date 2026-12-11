import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env';

// قيم كما قد تُكتب في لوحة Render
const base = { DATABASE_URL: '', ACCESS_KEY: '', DATA_MODE: '', LOG_LEVEL: '' };

describe('متغيرات البيئة من لوحات الاستضافة', () => {
  it('القيم الفارغة تعني الافتراضي', () => {
    const e = loadEnv(base);
    expect(e.DATA_MODE).toBe('live');
    expect(e.LOG_LEVEL).toBe('info');
    expect(e.DATABASE_URL).toBeUndefined();
    expect(e.ACCESS_KEY).toBeUndefined();
  });

  it('المسافات وحالة الأحرف لا تهم', () => {
    const e = loadEnv({ ...base, DATA_MODE: ' Live ', LOG_LEVEL: 'WARN', ACCESS_KEY: '  4d3a24c3e2b81ad1eb3bf224  ', DATABASE_URL: ' postgresql://u:p@h:5432/db \n' });
    expect(e.DATA_MODE).toBe('live');
    expect(e.LOG_LEVEL).toBe('warn');
    expect(e.ACCESS_KEY).toBe('4d3a24c3e2b81ad1eb3bf224');
    expect(e.DATABASE_URL).toBe('postgresql://u:p@h:5432/db');
  });

  it('قيمة غير صالحة: الرسالة تذكر المتغير والقيمة والقيم المقبولة', () => {
    expect(() => loadEnv({ ...base, DATA_MODE: 'production' })).toThrow(/DATA_MODE: القيمة "production" غير صالحة؛ اكتب live أو fixture/);
  });

  it('القيمة السرية في متغير خاطئ لا تُكتب في رسالة الخطأ', () => {
    const url = 'postgresql://app.ref:s3cretPassw0rd@pooler.example.com:5432/postgres?sslmode=require';
    const msg = loadEnvError({ ...base, DATA_MODE: url });
    expect(msg).toMatch(/DATA_MODE: القيمة رابط \(هل كان مكانه DATABASE_URL؟/);
    expect(msg).not.toContain('s3cret');
    const key = loadEnvError({ ...base, LOG_LEVEL: '4d3a24c3e2b81ad1eb3bf224fdd9bd887e2fde6d' });
    expect(key).toMatch(/LOG_LEVEL: القيمة من 40 حرفاً \(لم تُعرض/);
    expect(key).not.toContain('4d3a24c3');
  });

  it('مفتاح الرابط الخاص القصير يُرفض برسالة واضحة', () => {
    expect(() => loadEnv({ ...base, ACCESS_KEY: ' short ' })).toThrow(/ACCESS_KEY: 16 حرفاً على الأقل/);
  });
});

function loadEnvError(o: Record<string, string>): string {
  try { loadEnv(o); } catch (e) { return (e as Error).message; }
  return '';
}
