/** معاينة الودجت: السعر وتغيره وخطه الصغير، وموقعه بين الدعم والمقاومة، وأقرب حدث عالي التأثير. */
import { fmtTime, nearestLevels, pct, type EventType, type Metal, type Timeframe, type WidgetEventDTO, type WidgetMetalDTO, type WidgetsDTO } from '@meyar/core';
import type { Ctx } from '../context';
import { buildCalendar, type CalendarEvent } from './events';
import { meta } from './meta';
import { historyView, levelsFor, spotDTO } from './prices';

interface WidgetDef {
  label: string;
  tag: string;
  expected: { field: string; label: string }[];
  primary: string | null;
}

const fmtExpect = (v: number | string | null | undefined): string | null =>
  v === null || v === undefined || v === '' ? null : typeof v === 'number' ? pct(v, 1, '+') : v;

function metalWidget(ctx: Ctx, metal: Metal, tf: Timeframe): WidgetMetalDTO | null {
  const spot = spotDTO(ctx, metal);
  if (!spot) return null;
  const n = nearestLevels(levelsFor(ctx, metal));
  return {
    metal,
    price: spot.price,
    prevClose: spot.prevClose,
    changePct: spot.changePct,
    spark: historyView(ctx, metal, tf)?.values ?? [],
    support: n.support?.price ?? null,
    resistance: n.resistance?.price ?? null,
  };
}

export function widgetEvent(ctx: Ctx, e: CalendarEvent): WidgetEventDTO {
  const def = (ctx.cfg.events.types as Record<EventType, { widget?: WidgetDef }>)[e.type]?.widget;
  const expected = (def?.expected ?? [])
    .map((x) => ({ label: x.label, value: fmtExpect(e.expect[x.field]) }))
    .filter((x): x is { label: string; value: string } => x.value !== null);
  return {
    id: e.id,
    short: e.short,
    label: def?.label ?? e.short,
    tag: def?.tag ?? e.short,
    impact: e.impact,
    startsAt: e.startsAt,
    time: fmtTime(e.at),
    expected,
    primary: def?.primary ? fmtExpect(e.expect[def.primary]) : null,
  };
}

export function widgetsView(ctx: Ctx): WidgetsDTO {
  const w = ctx.cfg.app.widgets;
  const now = ctx.clock.now();
  const next = buildCalendar(ctx).find((e) => e.at > now && e.impact >= w.minImpact);
  return {
    meta: meta(ctx, ['spot', 'ticks', 'metalsHistory', 'config']),
    gold: metalWidget(ctx, 'gold', w.sparkTimeframe),
    silver: metalWidget(ctx, 'silver', w.sparkTimeframe),
    event: next ? widgetEvent(ctx, next) : null,
    nearEventHours: w.nearEventHours,
    updatedAt: new Date(now).toISOString(),
  };
}
