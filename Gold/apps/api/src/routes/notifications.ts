/** صندوق الإشعارات داخل التطبيق واشتراكات Web Push. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { deviceIdOf } from '../services/devices';
import { inbox, markRead } from '../services/notify';
import { pushKey, subscribe, unsubscribe } from '../services/push';

const b64url = z.string().min(8).max(256).regex(/^[A-Za-z0-9_-]+=*$/);
const Endpoint = z
  .string()
  .max(2048)
  .url()
  .refine((u) => u.startsWith('https://'), 'يجب أن يكون العنوان https');

export function notificationRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/notifications', async (req) => inbox(ctx, deviceIdOf(req)));

  /** تعليم الكل كمقروء، أو المعرفات المحددة فقط. */
  app.post('/api/notifications/read', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { ids } = z.object({ ids: z.array(z.string().max(64)).max(200).optional() }).parse(req.body ?? {});
    return { unread: await markRead(ctx, deviceId, ids) };
  });

  app.get('/api/push/key', async () => ({ key: pushKey(ctx) }));

  app.post('/api/push/subscribe', async (req, reply) => {
    const deviceId = deviceIdOf(req, true);
    const sub = z.object({ endpoint: Endpoint, keys: z.object({ p256dh: b64url, auth: b64url }) }).parse(req.body);
    await subscribe(ctx, deviceId, { endpoint: sub.endpoint, keys: sub.keys });
    reply.code(201);
    return { ok: true };
  });

  app.delete('/api/push/subscribe', async (req, reply) => {
    const deviceId = deviceIdOf(req, true);
    const { endpoint } = z.object({ endpoint: Endpoint }).parse(req.body);
    await unsubscribe(ctx, deviceId, endpoint);
    reply.code(204).send();
  });
}
