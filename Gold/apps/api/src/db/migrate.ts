/**
 * يطبّق ملفات الترحيل على قاعدة DATABASE_URL (أو PGlite المحلية).
 * صورة Docker تشغّله أثناء البناء لتجهيز مجلد PGlite مسبقاً: إنشاء القاعدة من الصفر
 * عند كل تشغيل يستهلك ذاكرة تتجاوز حد الخطة المجانية في Render (512MB).
 */
import { loadConfig } from '../config';
import { loadEnv } from '../env';
import { openDb } from './index';

const env = loadEnv();
const cfg = loadConfig(env.CONFIG_DIR);
const h = await openDb({ url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR, connectTimeoutMs: cfg.app.db.connectTimeoutSeconds * 1000 });
console.log(`تم تطبيق الترحيلات على ${h.kind === 'postgres' ? 'PostgreSQL' : 'PGlite'}`);
await h.close();
