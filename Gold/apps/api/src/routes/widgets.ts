import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';
import { widgetsView } from '../services/widgets';

export function widgetRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/widgets', async () => widgetsView(ctx));
}
