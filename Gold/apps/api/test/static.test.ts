import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIXTURE_NOW, testApp } from './helpers';

describe('خدمة واجهة الويب المبنية من نفس الخادم', () => {
  let dir: string;
  let t: Awaited<ReturnType<typeof testApp>>;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'meyar-dist-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>معيار</title>');
    writeFileSync(join(dir, 'app.js'), 'console.log(1)');
    t = await testApp(FIXTURE_NOW, { webDist: dir });
  });
  afterAll(async () => {
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('يبدأ الخادم ويخدم الملفات الثابتة', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/app.js' });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('console.log');
  });

  it('مسارات الواجهة (مثل /stocks) تعيد index.html دون تخزين مؤقت', async () => {
    for (const url of ['/', '/stocks', '/portfolio?view=paper']) {
      const r = await t.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(200);
      expect(r.body).toContain('<title>معيار</title>');
    }
    expect((await t.app.inject({ method: 'GET', url: '/events' })).headers['cache-control']).toBe('no-cache');
  });

  it('مسار /api غير معروف يبقى 404 بصيغة JSON', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ error: 'غير موجود' });
  });

  it('واجهة البرمجة تعمل بجانب الواجهة', async () => {
    const r = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(r.statusCode).toBe(200);
  });
});
