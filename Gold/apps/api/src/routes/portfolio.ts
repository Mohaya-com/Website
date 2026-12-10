import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { deviceIdOf, ensureDevice } from '../services/devices';
import { addHolding, deleteHolding, portfolioView, resetPortfolio, updateHolding } from '../services/portfolio';

const Mode = z.enum(['real', 'paper']);
const Num = z.number().finite();
const AddBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('metal'), metalKey: z.string().max(32), qty: Num, cost: Num.optional() }),
  z.object({ kind: z.literal('stock'), stockId: z.string().max(16), qty: Num, cost: Num.optional() }),
  z.object({ kind: z.literal('cash'), qty: Num }),
]);

export function portfolioRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/portfolio', async (req) => {
    const { mode } = z.object({ mode: Mode.default('real') }).parse(req.query);
    const deviceId = deviceIdOf(req);
    if (deviceId) await ensureDevice(ctx, deviceId);
    return portfolioView(ctx, deviceId, mode);
  });

  app.post('/api/portfolio/:mode/holdings', async (req, reply) => {
    const deviceId = deviceIdOf(req, true);
    const { mode } = z.object({ mode: Mode }).parse(req.params);
    const body = AddBody.parse(req.body);
    await ensureDevice(ctx, deviceId);
    await addHolding(ctx, deviceId, mode, body);
    reply.code(201);
    return portfolioView(ctx, deviceId, mode);
  });

  app.patch('/api/portfolio/:mode/holdings/:id', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { mode, id } = z.object({ mode: Mode, id: z.string().max(64) }).parse(req.params);
    const body = z.object({ qty: Num, cost: Num.optional() }).parse(req.body);
    await updateHolding(ctx, deviceId, mode, id, body);
    return portfolioView(ctx, deviceId, mode);
  });

  app.delete('/api/portfolio/:mode/holdings/:id', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { mode, id } = z.object({ mode: Mode, id: z.string().max(64) }).parse(req.params);
    await deleteHolding(ctx, deviceId, mode, id);
    return portfolioView(ctx, deviceId, mode);
  });

  app.post('/api/portfolio/:mode/reset', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { mode } = z.object({ mode: Mode }).parse(req.params);
    await ensureDevice(ctx, deviceId);
    await resetPortfolio(ctx, deviceId, mode);
    return portfolioView(ctx, deviceId, mode);
  });
}
