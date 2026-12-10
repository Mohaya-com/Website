import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { deviceIdOf, ensureDevice, HttpError, unreadCount } from '../services/devices';
import { historyView, homeView, liveView, TIMEFRAMES } from '../services/prices';
import { meta } from '../services/meta';

const historyQ = z.object({ metal: z.enum(['gold', 'silver']).default('gold'), tf: z.enum(TIMEFRAMES as [string, ...string[]]).default('hour') });

export function priceRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/health', async () => ({ ok: true, mode: ctx.mode, now: new Date(ctx.clock.now()).toISOString() }));
  app.get('/api/meta', async () => meta(ctx, Object.keys(ctx.cfg.app.sources).filter((k) => k !== 'fixture')));
  app.get('/api/live', async () => liveView(ctx));
  app.get('/api/history', async (req) => {
    const q = historyQ.parse(req.query);
    const h = historyView(ctx, q.metal as 'gold' | 'silver', q.tf as never);
    if (!h) throw new HttpError(503, 'البيانات التاريخية غير متاحة بعد');
    return h;
  });
  app.get('/api/home', async (req) => {
    const id = deviceIdOf(req);
    if (id) await ensureDevice(ctx, id);
    return homeView(ctx, await unreadCount(ctx, id));
  });
}
