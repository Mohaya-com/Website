import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_COOKIE, redactKey } from '../src/access';
import { FIXTURE_NOW, H, testApp } from './helpers';

// مفتاح بصيغة base64 كما يولّده Render، فيه + و/ و=
const KEY = 'k3Y+abc/DEF0123456789xyzQRS+tuv/WXYZ0123456=';

describe('الرابط الخاص (ACCESS_KEY)', () => {
  let dir: string;
  let t: Awaited<ReturnType<typeof testApp>>;
  let cookie: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'meyar-access-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>معيار</title>');
    writeFileSync(join(dir, 'sw.js'), 'self.addEventListener("push", () => {})');
    writeFileSync(join(dir, 'manifest.webmanifest'), '{"name":"معيار"}');
    writeFileSync(join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(dir, 'apple-touch-icon.png'), 'png');
    t = await testApp(FIXTURE_NOW, { webDist: dir, env: { ACCESS_KEY: KEY } });
  });
  afterAll(async () => {
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('بلا مفتاح: الصفحات تعرض صفحة "رابط خاص" وواجهة البرمجة 401، ولا فهرسة', async () => {
    const page = await t.app.inject({ method: 'GET', url: '/stocks' });
    expect(page.statusCode).toBe(401);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('برابط خاص');
    expect(page.body).not.toContain('<title>معيار</title>');
    expect(page.headers['x-robots-tag']).toBe('noindex, nofollow');
    const api = await t.app.inject({ method: 'GET', url: '/api/home', headers: H });
    expect(api.statusCode).toBe(401);
    expect(api.json().error).toContain('رابط خاص');
    expect((await t.app.inject({ method: 'GET', url: '/api/stream?device=x' })).statusCode).toBe(401);
  });

  it('فحص الصحة والملفات التي يطلبها المتصفح دون ملفات تعريف تبقى مفتوحة', async () => {
    for (const url of ['/api/health', '/sw.js', '/manifest.webmanifest', '/icon.svg', '/apple-touch-icon.png']) {
      const r = await t.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(200);
    }
  });

  it('مفتاح خاطئ أو ناقص يُرفض', async () => {
    for (const k of ['wrong', KEY.slice(0, -1), '', `${KEY}x`]) {
      const r = await t.app.inject({ method: 'GET', url: `/?key=${encodeURIComponent(k)}` });
      expect(r.statusCode, k).toBe(401);
      expect(r.headers['set-cookie']).toBeUndefined();
    }
  });

  it('الرابط بالمفتاح يحفظ ملف تعريف آمناً ويحوّل إلى الصفحة نفسها دون المفتاح', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/portfolio?view=paper&key=${encodeURIComponent(KEY)}` });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe('/portfolio?view=paper');
    const set = String(r.headers['set-cookie']);
    expect(set).toMatch(new RegExp(`^${ACCESS_COOKIE}=[0-9a-f]{64}; Path=/; Max-Age=${180 * 86400}; HttpOnly; SameSite=Lax$`));
    expect(set).not.toContain(KEY);
    cookie = set.split(';')[0]!;
  });

  it('المفتاح غير المُرمَّز في الرابط ("+" تصل مسافة) يُقبل أيضاً', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/?key=${KEY}` });
    expect(r.statusCode).toBe(303);
    expect(r.headers.location).toBe('/');
  });

  it('خلف HTTPS (Render) يحمل ملف التعريف Secure', async () => {
    const r = await t.app.inject({ method: 'GET', url: `/?key=${encodeURIComponent(KEY)}`, headers: { 'x-forwarded-proto': 'https' } });
    expect(String(r.headers['set-cookie'])).toContain('; Secure');
  });

  it('بملف التعريف: الصفحات وواجهة البرمجة والبث تعمل', async () => {
    const page = await t.app.inject({ method: 'GET', url: '/stocks', headers: { cookie } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>معيار</title>');
    const api = await t.app.inject({ method: 'GET', url: '/api/home', headers: { ...H, cookie: `other=1; ${cookie}` } });
    expect(api.statusCode).toBe(200);
    const post = await t.app.inject({ method: 'POST', url: '/api/alerts', headers: { ...H, cookie }, payload: { metal: 'gold', dir: 'up', target: 3900 } });
    expect(post.statusCode).toBeLessThan(300);
  });

  it('ملف تعريف مزوّر أو المفتاح نفسه في ملف التعريف يُرفض', async () => {
    for (const c of [`${ACCESS_COOKIE}=${'0'.repeat(64)}`, `${ACCESS_COOKIE}=${KEY}`, `x${cookie}`]) {
      expect((await t.app.inject({ method: 'GET', url: '/api/home', headers: { ...H, cookie: c } })).statusCode, c).toBe(401);
    }
  });

  it('المفتاح لا يُكتب في السجل', () => {
    expect(redactKey(`/stocks?view=1&key=${KEY}&x=2`)).toBe('/stocks?view=1&key=***&x=2');
    expect(redactKey(`/?key=${encodeURIComponent(KEY)}`)).toBe('/?key=***');
  });
});

describe('بلا ACCESS_KEY', () => {
  it('التطبيق مفتوح كما هو', async () => {
    const t = await testApp();
    try {
      expect((await t.app.inject({ method: 'GET', url: '/api/home', headers: H })).statusCode).toBe(200);
    } finally {
      await t.close();
    }
  });

  it('مفتاح قصير يُرفض عند التشغيل', async () => {
    await expect(testApp(FIXTURE_NOW, { env: { ACCESS_KEY: 'short' } })).rejects.toThrow(/16/);
  });
});
