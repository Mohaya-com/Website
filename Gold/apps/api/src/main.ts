import { buildApp } from './app';
import { createContext } from './bootstrap';
import { loadEnv } from './env';
import { loadCache } from './market/live/persist';
import { startScheduler } from './market/live/scheduler';
import { startDispatcher } from './services/dispatch';
import { loadSignals } from './services/signals';

const env = loadEnv();
// سطر قبل فتح القاعدة: إن توقف التشغيل بعده يُعرف أن السبب الاتصال بالقاعدة أو الذاكرة.
const dbLabel = env.DATABASE_URL ? 'PostgreSQL من DATABASE_URL' : 'PGlite داخل الخدمة';
console.log(`معيار: بدء التشغيل · فتح القاعدة (${dbLabel})…`);
const { ctx, dbh } = await createContext(env).catch((err: unknown) => {
  // Drizzle يغلّف خطأ الاتصال؛ السبب الفعلي (رفض، مهلة، كلمة مرور) في cause.
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  const msg = cause instanceof Error ? cause.message || (cause as NodeJS.ErrnoException).code || cause.name : String(cause);
  console.error(`معيار: تعذّر فتح القاعدة (${dbLabel}): ${msg}`);
  if (env.DATABASE_URL) console.error('راجع DATABASE_URL: كلمة المرور، واسم المستخدم، والمنفذ، وأن القاعدة غير متوقفة. انظر docs/RENDER.md.');
  process.exit(1);
});
const app = await buildApp(ctx, { logger: true });

// الوضع الحي: نحمّل آخر بيانات محفوظة فوراً ثم نبدأ الجلب الدوري من المصادر.
let scheduler: ReturnType<typeof startScheduler> | null = null;
if (ctx.mode === 'live') {
  const c = await loadCache(ctx);
  app.log.info(`من القاعدة: ${c.ticks} سعر لحظي، ${c.bars} شمعة، ${c.series} قيمة في السلاسل`);
  if (!env.DISABLE_SCHEDULER) {
    scheduler = startScheduler(ctx, { log: { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m) } });
  }
}

// سجل الإشارات الحية المحفوظ، ثم موزّع التنبيهات الدوري
const recorded = await loadSignals(ctx);
if (recorded) app.log.info(`سجل الإشارات الحية: ${recorded} إشارة`);
const dispatcher = env.DISABLE_SCHEDULER ? null : startDispatcher(ctx, { onError: (err) => app.log.error({ err }, 'alert dispatch failed') });

await app.listen({ port: env.PORT, host: env.HOST });
app.log.info(`معيار يعمل على http://${env.HOST}:${env.PORT} · الوضع: ${ctx.mode === 'fixture' ? 'عينة توضيحية' : 'بيانات حية'} · القاعدة: ${dbh.kind}`);

const shutdown = async () => {
  scheduler?.stop();
  dispatcher?.stop();
  await dispatcher?.idle();
  await app.close();
  await dbh.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
