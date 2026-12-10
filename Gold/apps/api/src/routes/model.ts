import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context';
import { forecastView } from '../services/forecast';
import { trackView } from '../services/track';
import { stocksView } from '../services/stocks';

export function modelRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/forecast', async () => forecastView(ctx));
  app.get('/api/track-record', async () => trackView(ctx));
  app.get('/api/stocks', async () => stocksView(ctx));
}
