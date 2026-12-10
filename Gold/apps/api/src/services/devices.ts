import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Ctx } from '../context';
import { devices, notifications } from '../db/schema';

const ID = /^[A-Za-z0-9-]{8,64}$/;

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** معرّف الجهاز المجهول من الترويسة X-Device-Id (يُنشأ في المتصفح ويُحفظ محلياً). */
export function deviceIdOf(req: FastifyRequest, required: true): string;
export function deviceIdOf(req: FastifyRequest, required?: false): string | null;
export function deviceIdOf(req: FastifyRequest, required = false): string | null {
  const h = req.headers['x-device-id'];
  const v = Array.isArray(h) ? h[0] : h;
  if (v && ID.test(v)) return v;
  if (required) throw new HttpError(400, 'معرّف الجهاز مفقود أو غير صالح');
  return null;
}

export async function ensureDevice(ctx: Ctx, id: string): Promise<void> {
  const now = new Date(ctx.clock.now());
  await ctx.db
    .insert(devices)
    .values({ id, createdAt: now, lastSeenAt: now })
    .onConflictDoUpdate({ target: devices.id, set: { lastSeenAt: sql`excluded.last_seen_at` } });
}

export async function unreadCount(ctx: Ctx, deviceId: string | null): Promise<number> {
  if (!deviceId) return 0;
  const [r] = await ctx.db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.deviceId, deviceId), isNull(notifications.readAt)));
  return r?.n ?? 0;
}
