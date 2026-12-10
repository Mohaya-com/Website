/** أدوات وضع العينة فقط (للاختبارات الشاملة والعرض): حقن سعر لحظي وتشغيل موزّع التنبيهات. لا تُسجَّل في الوضع الحي. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { ensureDevice } from '../services/devices';
import { runDispatch } from '../services/dispatch';
import { createNotification } from '../services/notify';

export function devRoutes(app: FastifyInstance, ctx: Ctx) {
  if (ctx.mode !== 'fixture') return;
  app.post('/api/dev/tick', async (req) => {
    const { metal, price } = z.object({ metal: z.enum(['gold', 'silver']), price: z.number().positive().finite() }).parse(req.body);
    const last = ctx.store.get().ticks[metal].at(-1)?.at ?? 0;
    const at = Math.max(ctx.clock.now(), last + 1000);
    ctx.store.pushTick(metal, price, at, 'fixture');
    return { metal, price, at: new Date(at).toISOString() };
  });

  /** تشغيل دورة واحدة من موزّع التنبيهات (الجدولة معطلة في الاختبارات الشاملة). */
  /** إشعار تجريبي لجهاز (لاختبار صندوق الإشعارات). */
  app.post('/api/dev/notify', async (req, reply) => {
    const b = z
      .object({ device: z.string().regex(/^[A-Za-z0-9-]{8,64}$/), kind: z.string().max(32), title: z.string().max(200), body: z.string().max(500), url: z.string().max(200).nullable().optional() })
      .parse(req.body);
    await ensureDevice(ctx, b.device);
    reply.code(201);
    return createNotification(ctx, b.device, { kind: b.kind, title: b.title, body: b.body, url: b.url ?? null });
  });

  app.post('/api/dev/dispatch', async (req) => {
    const { device } = z.object({ device: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional() }).parse(req.body ?? {});
    return { sent: await runDispatch(ctx, { device }) };
  });
}
