import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { answer, assistantView } from '../services/assistant';
import { deviceIdOf, ensureDevice } from '../services/devices';

export function assistantRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/assistant', async () => assistantView(ctx));

  app.post('/api/assistant', async (req) => {
    const { question } = z.object({ question: z.string().trim().min(1).max(300) }).parse(req.body);
    const deviceId = deviceIdOf(req);
    if (deviceId) await ensureDevice(ctx, deviceId);
    return answer(ctx, deviceId, question);
  });
}
