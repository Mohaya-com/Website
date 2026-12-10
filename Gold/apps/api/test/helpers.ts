import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { createContext } from '../src/bootstrap';
import { fixedClock } from '../src/clock';
import { loadEnv } from '../src/env';
import type { Ctx } from '../src/context';

export const FIXTURE_NOW = '2026-12-09T21:00:00Z';

/** خادم بوضع العينة وقاعدة PGlite في الذاكرة وساعة ثابتة يمكن تحريكها. */
export async function testApp(now = FIXTURE_NOW, opts: { webDist?: string; env?: Record<string, string> } = {}) {
  const env = loadEnv({ DATA_MODE: 'fixture', PGLITE_DIR: 'memory', WEB_DIST: opts.webDist ?? '/nonexistent', DISABLE_SCHEDULER: 'true', DATABASE_URL: '', ...opts.env });
  delete (env as { DATABASE_URL?: string }).DATABASE_URL;
  const clock = fixedClock(now);
  const { ctx, dbh } = await createContext(env, { clock });
  const app = await buildApp(ctx);
  return { app, ctx: ctx as Ctx, clock, close: async () => { await app.close(); await dbh.close(); } };
}

export const DEVICE = 'test-device-0001';
export const H = { 'x-device-id': DEVICE };

export async function getJson<T = any>(app: FastifyInstance, url: string, headers: Record<string, string> = {}): Promise<T> {
  const r = await app.inject({ method: 'GET', url, headers });
  if (r.statusCode !== 200) throw new Error(`${url} → ${r.statusCode} ${r.body}`);
  return r.json() as T;
}
