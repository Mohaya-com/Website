import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { alertsView, createAlert, deleteAlert, setAlertEnabled, setPref } from '../services/alerts';
import { deviceIdOf, ensureDevice } from '../services/devices';

const Id = z.object({ id: z.string().max(64) });

export function alertRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/alerts', async (req) => alertsView(ctx, deviceIdOf(req)));

  app.post('/api/alerts', async (req, reply) => {
    const deviceId = deviceIdOf(req, true);
    const body = z.object({ metal: z.enum(['gold', 'silver']), dir: z.enum(['up', 'down']), target: z.number().finite() }).parse(req.body);
    await ensureDevice(ctx, deviceId);
    reply.code(201);
    return createAlert(ctx, deviceId, body);
  });

  app.patch('/api/alerts/:id', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { id } = Id.parse(req.params);
    const { on } = z.object({ on: z.boolean() }).parse(req.body);
    return setAlertEnabled(ctx, deviceId, id, on);
  });

  app.delete('/api/alerts/:id', async (req, reply) => {
    const deviceId = deviceIdOf(req, true);
    const { id } = Id.parse(req.params);
    await deleteAlert(ctx, deviceId, id);
    reply.code(204).send();
  });

  app.put('/api/alert-prefs/:key', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { key } = z.object({ key: z.string().max(32) }).parse(req.params);
    const { on } = z.object({ on: z.boolean() }).parse(req.body);
    await ensureDevice(ctx, deviceId);
    return { prefs: await setPref(ctx, deviceId, key, on) };
  });
}
