/** التنبيهات السعرية وتفضيلات تنبيهات الأحداث، وتقييم التنبيهات مع كل سعر لحظي. */
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { distancePct, fmtNum, hasCrossed, type AlertDTO, type AlertPrefDTO, type AlertsDTO, type Metal } from '@meyar/core';
import type { Ctx } from '../context';
import { alertPrefs, alerts } from '../db/schema';
import type { TickEvent } from '../market/store';
import { HttpError } from './devices';
import { meta } from './meta';
import { createNotification } from './notify';
import { pushKey } from './push';

const NAME: Record<Metal, string> = { gold: 'الذهب', silver: 'الفضة' };
const digits = (m: Metal) => (m === 'gold' ? 0 : 2);
export const fmtTarget = (m: Metal, v: number) => '$' + fmtNum(v, digits(m));
export const alertTitle = (m: Metal, dir: 'up' | 'down', target: number) => `${NAME[m]} ${dir === 'up' ? 'فوق' : 'تحت'} ${fmtTarget(m, target)}`;

type AlertRow = typeof alerts.$inferSelect;

function spot(ctx: Ctx, m: Metal): number | null {
  return ctx.store.get().spot[m]?.price ?? null;
}

function toDTO(ctx: Ctx, r: AlertRow): AlertDTO {
  const m = r.metal as Metal;
  const cur = spot(ctx, m);
  return {
    id: r.id,
    metal: m,
    dir: r.direction as 'up' | 'down',
    target: r.target,
    on: r.enabled,
    createdAt: r.createdAt.toISOString(),
    triggeredAt: r.triggeredAt ? r.triggeredAt.toISOString() : null,
    triggeredPrice: r.triggeredPrice,
    distancePct: cur ? distancePct(r.target, cur) : null,
  };
}

/** مدة بالعربية: "ساعة"، "ساعتين"، "3 ساعات"، "45 دقيقة". */
export function durText(min: number): string {
  if (min % 60 !== 0) return `${min} دقيقة`;
  const h = min / 60;
  return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
}

/** نصوص التفضيلات من الإعداد مع تعويض القيم (مثل نسبة الحركة الحادة ووقت الملخص). */
function prefText(ctx: Ctx, s: string): string {
  const a = ctx.cfg.app.alerts;
  const dur = durText;
  const before = a.beforeEventMinutes % 60 === 0 && a.beforeEventMinutes / 60 <= 2 ? 'ب' + dur(a.beforeEventMinutes) : `بـ ${dur(a.beforeEventMinutes)}`;
  return s
    .replace('{before}', before)
    .replace('{spikePct}', fmtNum(a.spikePct, a.spikePct % 1 ? 1 : 0))
    .replace('{spikeWindow}', dur(a.spikeWindowMinutes))
    .replace('{morningTime}', a.morningTime.replace(/^0/, ''));
}

export async function prefsFor(ctx: Ctx, deviceId: string | null): Promise<AlertPrefDTO[]> {
  const rows = deviceId ? await ctx.db.select().from(alertPrefs).where(eq(alertPrefs.deviceId, deviceId)) : [];
  const set = new Map(rows.map((r) => [r.key, r.enabled]));
  return ctx.cfg.app.alerts.prefs.map((p) => ({ key: p.key, title: prefText(ctx, p.title), sub: prefText(ctx, p.sub), on: set.get(p.key) ?? p.default }));
}

/** هل التفضيل مفعّل لهذا الجهاز (أو افتراضياً)؟ */
export async function prefOn(ctx: Ctx, deviceId: string, key: string): Promise<boolean> {
  return (await prefsFor(ctx, deviceId)).find((p) => p.key === key)?.on ?? false;
}

export async function alertsView(ctx: Ctx, deviceId: string | null): Promise<AlertsDTO> {
  const rows = deviceId ? await ctx.db.select().from(alerts).where(eq(alerts.deviceId, deviceId)).orderBy(desc(alerts.createdAt)) : [];
  const prefs = await prefsFor(ctx, deviceId);
  const prices: AlertsDTO['prices'] = {};
  for (const m of ['gold', 'silver'] as const) {
    const p = spot(ctx, m);
    if (p) prices[m] = p;
  }
  return {
    meta: meta(ctx, ['spot']),
    prices,
    alerts: rows.map((r) => toDTO(ctx, r)),
    prefs,
    activeCount: rows.filter((r) => r.enabled).length + prefs.filter((p) => p.on).length,
    quickPcts: ctx.cfg.app.alerts.quickPcts,
    pushKey: pushKey(ctx),
  };
}

export async function createAlert(ctx: Ctx, deviceId: string, input: { metal: Metal; dir: 'up' | 'down'; target: number }): Promise<AlertDTO> {
  const cur = spot(ctx, input.metal);
  if (!cur) throw new HttpError(503, 'السعر الحالي غير متاح بعد، حاول بعد قليل');
  const { maxPerDevice, maxTargetRatio } = ctx.cfg.app.alerts;
  const target = Number(input.target.toFixed(digits(input.metal)));
  if (!(target > 0) || target > cur * maxTargetRatio || target < cur / maxTargetRatio) throw new HttpError(422, 'أدخل سعراً صحيحاً بالدولار');
  if (input.dir === 'up' && target <= cur) throw new HttpError(422, `السعر الحالي ${fmtTarget(input.metal, cur)} أعلى من الهدف؛ اختر «تحت» أو سعراً أعلى`);
  if (input.dir === 'down' && target >= cur) throw new HttpError(422, `السعر الحالي ${fmtTarget(input.metal, cur)} أقل من الهدف؛ اختر «فوق» أو سعراً أقل`);
  const existing = await ctx.db.select({ id: alerts.id }).from(alerts).where(eq(alerts.deviceId, deviceId));
  if (existing.length >= maxPerDevice) throw new HttpError(409, `الحد الأقصى ${maxPerDevice} تنبيهاً لكل جهاز`);
  const [row] = await ctx.db
    .insert(alerts)
    .values({ deviceId, metal: input.metal, direction: input.dir, target, enabled: true, lastPrice: cur, createdAt: new Date(ctx.clock.now()) })
    .returning();
  return toDTO(ctx, row!);
}

async function ownAlert(ctx: Ctx, deviceId: string, id: string): Promise<AlertRow> {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'التنبيه غير موجود');
  const [row] = await ctx.db.select().from(alerts).where(and(eq(alerts.id, id), eq(alerts.deviceId, deviceId)));
  if (!row) throw new HttpError(404, 'التنبيه غير موجود');
  return row;
}

/** إيقاف مؤقت أو إعادة تفعيل. إعادة التفعيل تبدأ المراقبة من السعر الحالي كي لا يُطلق فوراً. */
export async function setAlertEnabled(ctx: Ctx, deviceId: string, id: string, on: boolean): Promise<AlertDTO> {
  const row = await ownAlert(ctx, deviceId, id);
  const patch: Partial<AlertRow> = { enabled: on };
  if (on) Object.assign(patch, { triggeredAt: null, triggeredPrice: null, lastPrice: spot(ctx, row.metal as Metal) });
  const [upd] = await ctx.db.update(alerts).set(patch).where(eq(alerts.id, row.id)).returning();
  return toDTO(ctx, upd!);
}

export async function deleteAlert(ctx: Ctx, deviceId: string, id: string): Promise<void> {
  const row = await ownAlert(ctx, deviceId, id);
  await ctx.db.delete(alerts).where(eq(alerts.id, row.id));
}

export async function setPref(ctx: Ctx, deviceId: string, key: string, on: boolean): Promise<AlertPrefDTO[]> {
  if (!ctx.cfg.app.alerts.prefs.some((p) => p.key === key)) throw new HttpError(404, 'نوع التنبيه غير معروف');
  const now = new Date(ctx.clock.now());
  await ctx.db
    .insert(alertPrefs)
    .values({ deviceId, key, enabled: on, updatedAt: now })
    .onConflictDoUpdate({ target: [alertPrefs.deviceId, alertPrefs.key], set: { enabled: on, updatedAt: now } });
  return prefsFor(ctx, deviceId);
}

/** يقيّم التنبيهات المفعلة لمعدن عند سعر جديد. يعيد عدد التنبيهات التي تحققت. */
export async function evaluateAlerts(ctx: Ctx, e: Pick<TickEvent, 'metal' | 'price' | 'at'>): Promise<number> {
  const rows = await ctx.db
    .select()
    .from(alerts)
    .where(and(eq(alerts.metal, e.metal), eq(alerts.enabled, true), isNull(alerts.triggeredAt)))
    .orderBy(asc(alerts.createdAt));
  let fired = 0;
  for (const r of rows) {
    const dir = r.direction as 'up' | 'down';
    if (hasCrossed(dir, r.target, r.lastPrice, e.price)) {
      const at = new Date(e.at);
      // تحديث مشروط: يمنع الإطلاق المزدوج إن تزامن تقييمان
      const upd = await ctx.db
        .update(alerts)
        .set({ enabled: false, triggeredAt: at, triggeredPrice: e.price, lastPrice: e.price })
        .where(and(eq(alerts.id, r.id), isNull(alerts.triggeredAt)))
        .returning({ id: alerts.id });
      if (!upd.length) continue;
      fired++;
      await createNotification(ctx, r.deviceId, {
        kind: 'price',
        title: alertTitle(e.metal, dir, r.target),
        body: `تحقق تنبيهك: السعر الآن ${fmtTarget(e.metal, e.price)}`,
        url: '/alerts',
        dedupeKey: `alert:${r.id}:${at.toISOString()}`,
      });
    } else if (r.lastPrice !== e.price) {
      await ctx.db.update(alerts).set({ lastPrice: e.price }).where(eq(alerts.id, r.id));
    }
  }
  return fired;
}

const engines = new WeakMap<Ctx, () => Promise<unknown>>();

/** يربط التقييم بالأسعار اللحظية، بالتتابع كي لا تتداخل التقييمات. */
export function startAlertEngine(ctx: Ctx, onError: (err: unknown) => void = () => {}): () => void {
  let chain: Promise<unknown> = Promise.resolve();
  const off = ctx.store.onTick((e) => {
    chain = chain.then(() => evaluateAlerts(ctx, e)).catch(onError);
  });
  engines.set(ctx, () => chain);
  return () => {
    off();
    engines.delete(ctx);
  };
}

/** ينتظر انتهاء التقييمات الجارية (للاختبارات وعند الإغلاق). */
export async function alertEngineIdle(ctx: Ctx): Promise<void> {
  await engines.get(ctx)?.();
}
