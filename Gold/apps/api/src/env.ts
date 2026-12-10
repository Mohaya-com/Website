/** متغيرات البيئة. كل القيم الأخرى تأتي من ملفات config/*.json. */
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default('127.0.0.1'),
  /** live: بيانات حقيقية من المصادر. fixture: عينة توضيحية ثابتة للاختبارات واللقطات. */
  DATA_MODE: z.enum(['live', 'fixture']).default('live'),
  /** وقت ثابت لوضع العينة (ISO). */
  FIXTURE_NOW: z.string().optional(),
  /** PostgreSQL. إن لم يُحدَّد تُستخدم PGlite محلياً. */
  DATABASE_URL: z.string().optional(),
  /** مجلد PGlite، أو memory لقاعدة في الذاكرة. */
  PGLITE_DIR: z.string().default(resolve(root, '.data/pglite')),
  CONFIG_DIR: z.string().default(resolve(root, 'config')),
  /** يقدّم الواجهة المبنية من apps/web/dist إن وُجد. */
  WEB_DIST: z.string().default(resolve(root, 'apps/web/dist')),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
  /** تعطيل الجدولة (للاختبارات). */
  DISABLE_SCHEDULER: z.stringbool().default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** مهلة طلبات المصادر الخارجية بالمللي ثانية. */
  FETCH_TIMEOUT_MS: z.coerce.number().int().default(15000),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return schema.parse({ ...process.env, ...overrides });
}

export const ROOT_DIR = root;
