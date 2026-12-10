import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../context';
import { eventReminders } from '../db/schema';
import { deviceIdOf, ensureDevice, HttpError } from '../services/devices';
import { buildCalendar, eventsView } from '../services/events';

export async function reminderIds(ctx: Ctx, deviceId: string | null): Promise<string[]> {
  if (!deviceId) return [];
  const rows = await ctx.db.select({ id: eventReminders.eventId }).from(eventReminders).where(eq(eventReminders.deviceId, deviceId));
  return rows.map((r) => r.id);
}

export function eventRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/events', async (req) => eventsView(ctx, await reminderIds(ctx, deviceIdOf(req))));

  /** تفعيل أو إلغاء تذكير حدث. */
  app.put('/api/reminders/:eventId', async (req) => {
    const deviceId = deviceIdOf(req, true);
    const { eventId } = z.object({ eventId: z.string().min(3).max(80) }).parse(req.params);
    const { on } = z.object({ on: z.boolean() }).parse(req.body);
    const ev = buildCalendar(ctx).find((e) => e.id === eventId);
    if (!ev) throw new HttpError(404, 'الحدث غير موجود');
    await ensureDevice(ctx, deviceId);
    if (on) {
      if (ev.at <= ctx.clock.now()) throw new HttpError(409, 'الحدث صدر بالفعل');
      const remindAt = new Date(ev.at - ctx.cfg.app.alerts.beforeEventMinutes * 60_000);
      await ctx.db
        .insert(eventReminders)
        .values({ deviceId, eventId, eventTitle: ev.title, startsAt: new Date(ev.at), remindAt, createdAt: new Date(ctx.clock.now()) })
        .onConflictDoUpdate({ target: [eventReminders.deviceId, eventReminders.eventId], set: { remindAt, startsAt: new Date(ev.at), sentAt: null } });
    } else {
      await ctx.db.delete(eventReminders).where(and(eq(eventReminders.deviceId, deviceId), eq(eventReminders.eventId, eventId)));
    }
    return { eventId, on, reminders: await reminderIds(ctx, deviceId) };
  });
}
