/** متغيرات البيئة. كل القيم الأخرى تأتي من ملفات config/*.json. */
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');

/**
 * وصف القيمة المرفوضة في رسالة الخطأ. السجلات قد يراها غيرك، وقد تُلصق في متغير خاطئ قيمةٌ سرية
 * (رابط قاعدة بكلمة مرورها، أو مفتاح)، فلا تُعرض إلا القيم القصيرة البسيطة.
 */
function shownValue(v: unknown): string {
  const s = String(v);
  if (s.includes('://')) return 'رابط (هل كان مكانه DATABASE_URL؟ لم يُعرض لأنه قد يحتوي على كلمة مرور)';
  if (s.length <= 24 && /^[\p{L}\p{N} ._-]*$/u.test(s)) return `"${s}"`;
  return `من ${s.length} حرفاً (لم تُعرض لأنها قد تكون سرية)`;
}

/** خيار من قائمة، دون اعتبار لحالة الأحرف، مع رسالة تصف القيمة المرفوضة وتذكر القيم المقبولة. */
const oneOf = <const T extends readonly [string, ...string[]]>(name: string, values: T, fallback: T[number]) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.toLowerCase() : v),
    z.enum(values, { error: (iss) => `${name}: القيمة ${shownValue(iss.input)} غير صالحة؛ اكتب ${values.join(' أو ')}، أو احذف المتغير لاستخدام ${fallback}` }).default(fallback),
  );

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default('127.0.0.1'),
  /** live: بيانات حقيقية من المصادر. fixture: عينة توضيحية ثابتة للاختبارات واللقطات. */
  DATA_MODE: oneOf('DATA_MODE', ['live', 'fixture'], 'live'),
  /** وقت ثابت لوضع العينة (ISO). */
  FIXTURE_NOW: z.string().optional(),
  /** PostgreSQL. إن لم يُحدَّد تُستخدم PGlite محلياً. */
  DATABASE_URL: z.string().optional(),
  /** مجلد PGlite، أو memory لقاعدة في الذاكرة. */
  PGLITE_DIR: z.string().default(resolve(root, '.data/pglite')),
  CONFIG_DIR: z.string().default(resolve(root, 'config')),
  /** يقدّم الواجهة المبنية من apps/web/dist إن وُجد. */
  WEB_DIST: z.string().default(resolve(root, 'apps/web/dist')),
  /** مفتاح الرابط الخاص: إن ضُبط لا يُفتح التطبيق إلا بالرابط ‎/?key=<ACCESS_KEY>. فارغ = التطبيق مفتوح. */
  ACCESS_KEY: z.string().min(16, 'ACCESS_KEY: 16 حرفاً على الأقل').optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  /** جهة الاتصال في مفاتيح VAPID (mailto: أو https:). إن لم تُضبط يُستخدم رابط الخدمة على Render. */
  VAPID_SUBJECT: z.string().optional(),
  /** يضبطه Render تلقائياً برابط الخدمة العام. */
  RENDER_EXTERNAL_URL: z.string().optional(),
  /** تعطيل الجدولة (للاختبارات). */
  DISABLE_SCHEDULER: z.stringbool().default(false),
  LOG_LEVEL: oneOf('LOG_LEVEL', ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], 'info'),
  /** مهلة طلبات المصادر الخارجية بالمللي ثانية. */
  FETCH_TIMEOUT_MS: z.coerce.number().int().default(15000),
});

export type Env = z.infer<typeof schema>;

/**
 * القيم المنسوخة في لوحات الاستضافة قد تحمل مسافات في أولها أو آخرها فتُزال،
 * والقيمة الفارغة تعني "غير مضبوط" فتُستخدم القيمة الافتراضية.
 */
export function loadEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  const raw: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries({ ...process.env, ...overrides })) {
    const t = v?.trim();
    raw[k] = t ? t : undefined;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Error(`متغيرات البيئة غير صالحة:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export const ROOT_DIR = root;
