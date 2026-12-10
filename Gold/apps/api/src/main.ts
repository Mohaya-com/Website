import { buildApp } from './app';
import { createContext } from './bootstrap';
import { loadEnv } from './env';
import { loadCache } from './market/live/persist';
import { startScheduler } from './market/live/scheduler';

const env = loadEnv();
const { ctx, dbh } = await createContext(env);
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

await app.listen({ port: env.PORT, host: env.HOST });
app.log.info(`معيار يعمل على http://${env.HOST}:${env.PORT} · الوضع: ${ctx.mode === 'fixture' ? 'عينة توضيحية' : 'بيانات حية'} · القاعدة: ${dbh.kind}`);

const shutdown = async () => {
  scheduler?.stop();
  await app.close();
  await dbh.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
