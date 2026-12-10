import { buildApp } from './app';
import { createContext } from './bootstrap';
import { loadEnv } from './env';

const env = loadEnv();
const { ctx, dbh } = await createContext(env);
const app = await buildApp(ctx, { logger: true });
await app.listen({ port: env.PORT, host: env.HOST });
app.log.info(`معيار يعمل على http://${env.HOST}:${env.PORT} · الوضع: ${ctx.mode === 'fixture' ? 'عينة توضيحية' : 'بيانات حية'} · القاعدة: ${dbh.kind}`);

const shutdown = async () => {
  await app.close();
  await dbh.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
