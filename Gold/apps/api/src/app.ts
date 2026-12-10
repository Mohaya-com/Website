/** بناء خادم Fastify بكل المسارات. يُستخدم في التشغيل وفي الاختبارات (inject). */
import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Ctx } from './context';
import { HttpError } from './services/devices';
import { priceRoutes } from './routes/prices';
import { streamRoutes } from './routes/stream';
import { eventRoutes } from './routes/events';
import { modelRoutes } from './routes/model';
import { alertRoutes } from './routes/alerts';
import { devRoutes } from './routes/dev';
import { portfolioRoutes } from './routes/portfolio';
import { assistantRoutes } from './routes/assistant';
import { widgetRoutes } from './routes/widgets';
import { notificationRoutes } from './routes/notifications';
import { startPush } from './services/push';
import { alertEngineIdle, startAlertEngine } from './services/alerts';
import { accessGate, redactKey } from './access';

export async function buildApp(ctx: Ctx, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const logger = opts.logger
    ? {
        level: ctx.env.LOG_LEVEL,
        // مفتاح الرابط الخاص لا يُكتب في السجل
        serializers: { req: (req: { method: string; url: string; ip?: string }) => ({ method: req.method, url: redactKey(req.url), remoteAddress: req.ip }) },
      }
    : false;
  const app = Fastify({ logger, bodyLimit: 64 * 1024 });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'بيانات غير صالحة', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.status(500).send({ error: 'حدث خطأ غير متوقع' });
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!reply.getHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // رابط خاص قبل الإطلاق: يُفعَّل بضبط ACCESS_KEY
  if (ctx.env.ACCESS_KEY) accessGate(app, ctx.env.ACCESS_KEY, ctx.cfg.app.access.cookieDays);

  priceRoutes(app, ctx);
  eventRoutes(app, ctx);
  modelRoutes(app, ctx);
  alertRoutes(app, ctx);
  portfolioRoutes(app, ctx);
  assistantRoutes(app, ctx);
  widgetRoutes(app, ctx);
  notificationRoutes(app, ctx);
  devRoutes(app, ctx);
  streamRoutes(app, ctx);

  // واجهة الويب المبنية (إن وُجدت) تُخدم من نفس الخادم، وأي مسار غير معروف خارج /api يعيد index.html لتتولاه الواجهة
  const webDist = existsSync(ctx.env.WEB_DIST);
  if (webDist) {
    const fastifyStatic = (await import('@fastify/static')).default;
    await app.register(fastifyStatic, { root: ctx.env.WEB_DIST, prefix: '/', wildcard: false });
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'غير موجود' });
    if (webDist && req.method === 'GET') return reply.header('Cache-Control', 'no-cache').sendFile('index.html', { cacheControl: false });
    return reply.status(404).send('Not found');
  });

  // تقييم التنبيهات السعرية مع كل سعر لحظي
  const stopAlerts = startAlertEngine(ctx, (err) => app.log.error({ err }, 'alert evaluation failed'));
  // Web Push عند توفر مفاتيح VAPID (resolveVapid)؛ وإلا تبقى الإشعارات داخل التطبيق وعبر البث المفتوح
  const stopPush = startPush(ctx, { onError: (err) => app.log.warn({ err }, 'web push failed') });
  app.addHook('onClose', async () => {
    await alertEngineIdle(ctx);
    stopAlerts();
    stopPush?.();
  });

  return app;
}
