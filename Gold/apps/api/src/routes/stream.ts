/** بث الأسعار اللحظية والإشعارات عبر Server-Sent Events دون إعادة تحميل الصفحة. */
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';
import { notifyBus } from '../services/bus';
import { ensureDevice } from '../services/devices';

const DEVICE = /^[A-Za-z0-9-]{8,64}$/;

export function streamRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/stream', (req, reply) => {
    const q = req.query as { device?: string };
    const device = q.device && DEVICE.test(q.device) ? q.device : null;
    // الجهاز الذي يفتح التطبيق يُسجَّل نشطاً كي تصله تنبيهات الأحداث العامة
    if (device) void ensureDevice(ctx, device).catch(() => {});
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    res.write('retry: 5000\n\n');
    for (const metal of ['gold', 'silver'] as const) {
      const sp = ctx.store.get().spot[metal];
      if (sp) send('tick', { metal, price: sp.price, at: new Date(sp.at).toISOString(), prevClose: sp.prevClose });
    }
    const offTick = ctx.store.onTick((e) => send('tick', { metal: e.metal, price: e.price, at: new Date(e.at).toISOString(), prevClose: e.prevClose }));
    const offNote = device ? notifyBus.on(device, (n) => send('notification', n)) : () => {};
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    const close = () => {
      clearInterval(ping);
      offTick();
      offNote();
    };
    req.raw.on('close', close);
  });
}
