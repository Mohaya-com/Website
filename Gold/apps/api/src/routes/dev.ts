/** أدوات وضع العينة فقط (للاختبارات الشاملة والعرض): حقن سعر لحظي. لا تُسجَّل في الوضع الحي. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';

export function devRoutes(app: FastifyInstance, ctx: Ctx) {
  if (ctx.mode !== 'fixture') return;
  app.post('/api/dev/tick', async (req) => {
    const { metal, price } = z.object({ metal: z.enum(['gold', 'silver']), price: z.number().positive().finite() }).parse(req.body);
    const last = ctx.store.get().ticks[metal].at(-1)?.at ?? 0;
    const at = Math.max(ctx.clock.now(), last + 1000);
    ctx.store.pushTick(metal, price, at, 'fixture');
    return { metal, price, at: new Date(at).toISOString() };
  });
}
