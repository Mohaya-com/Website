/** يطبّق ملفات الترحيل على قاعدة DATABASE_URL (أو PGlite المحلية). */
import { loadEnv } from '../env';
import { openDb } from './index';

const env = loadEnv();
const h = await openDb({ url: env.DATABASE_URL, pgliteDir: env.PGLITE_DIR });
console.log(`تم تطبيق الترحيلات على ${h.kind === 'postgres' ? 'PostgreSQL' : 'PGlite'}`);
await h.close();
