import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from '../src/db';
import { loadEnv } from '../src/env';
import { resolveVapid } from '../src/services/push';

const dirs: string[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'meyar-vapid-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const env = (o: Record<string, string> = {}) => {
  const e = loadEnv({ DATA_MODE: 'live', DATABASE_URL: '', VAPID_PUBLIC_KEY: '', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: '', RENDER_EXTERNAL_URL: '', ...o });
  delete (e as { DATABASE_URL?: string }).DATABASE_URL;
  return e;
};

async function withDb<T>(dir: string, fn: (db: Awaited<ReturnType<typeof openDb>>['db']) => Promise<T>): Promise<T> {
  const h = await openDb({ pgliteDir: dir });
  try {
    return await fn(h.db);
  } finally {
    await h.close();
  }
}

describe('مفاتيح Web Push دون إعداد', () => {
  it('الوضع الحي: تُولَّد مرة وتبقى نفسها بعد إعادة التشغيل', async () => {
    const dir = tempDir();
    const first = await withDb(dir, (db) => resolveVapid(env(), db));
    expect(first?.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(first?.privateKey).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const again = await withDb(dir, (db) => resolveVapid(env(), db));
    expect(again).toEqual(first);
  });

  it('مفاتيح البيئة لها الأولوية ولا يُحفظ شيء', async () => {
    const dir = tempDir();
    const v = await withDb(dir, (db) => resolveVapid(env({ VAPID_PUBLIC_KEY: 'BPub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:me@example.org' }), db));
    expect(v).toEqual({ publicKey: 'BPub', privateKey: 'priv', subject: 'mailto:me@example.org' });
    const generated = await withDb(dir, (db) => resolveVapid(env(), db));
    expect(generated?.publicKey).not.toBe('BPub');
  });

  it('وضع العينة بلا مفاتيح البيئة: لا Push', async () => {
    expect(await withDb(tempDir(), (db) => resolveVapid(env({ DATA_MODE: 'fixture' }), db))).toBeNull();
  });

  it('جهة الاتصال: VAPID_SUBJECT ثم رابط Render ثم القيمة الافتراضية', async () => {
    const dir = tempDir();
    expect((await withDb(dir, (db) => resolveVapid(env({ RENDER_EXTERNAL_URL: 'https://meyar.onrender.com' }), db)))?.subject).toBe('https://meyar.onrender.com');
    expect((await withDb(dir, (db) => resolveVapid(env({ RENDER_EXTERNAL_URL: 'https://meyar.onrender.com', VAPID_SUBJECT: 'mailto:a@b.co' }), db)))?.subject).toBe('mailto:a@b.co');
    expect((await withDb(dir, (db) => resolveVapid(env(), db)))?.subject).toMatch(/^mailto:/);
  });
});
