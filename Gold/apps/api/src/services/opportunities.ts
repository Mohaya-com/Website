/**
 * شاشة الفرص: حالة سوق الذهب، رادار مفاجأة التضخم، الحركة المسعّرة حول الأحداث،
 * مناطق الدخول مع تنبيهاتها، حساسية الأسهم للعوامل الكبرى (بلا عمود للذهب)، ومعنويات سوق الذهب.
 */
import { and, eq, isNull } from 'drizzle-orm';
import {
  cotSignal, factorCorrelations, fmtDayMonth, fmtTime, radarOptions, regimeNote, sentimentComposite, sentimentLabel,
  sentimentMarkerPct, withLi, zonedParts, type OpportunitiesDTO, type SentimentItemDTO, type ZoneDTO,
} from '@meyar/core';
import type { Ctx } from '../context';
import { alerts } from '../db/schema';
import { buildCalendar, type CalendarEvent } from './events';
import { meta } from './meta';
import { currentRegime } from './model';
import { levelsFor } from './prices';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** "اليوم 16:30" أو "غداً 16:30" أو "30 ديسمبر 22:00" بتوقيت الرياض. */
function whenText(at: number, now: number, sep: string): string {
  const a = zonedParts(at);
  const n = zonedParts(now);
  const t = zonedParts(now + DAY);
  const same = (x: typeof a, y: typeof a) => x.year === y.year && x.month === y.month && x.day === y.day;
  const day = same(a, n) ? 'اليوم' : same(a, t) ? 'غداً' : fmtDayMonth(at);
  return `${day}${sep}${fmtTime(at)}`;
}

interface TypeDef {
  topic?: string;
  short: string;
}

function recentHighImpact(ctx: Ctx, cal: CalendarEvent[], hours: number): CalendarEvent | null {
  const now = ctx.clock.now();
  return cal.filter((e) => e.status === 'released' && e.impact === 3 && now - e.at <= hours * HOUR).sort((a, b) => b.at - a.at)[0] ?? null;
}

function regimeCard(ctx: Ctx, cal: CalendarEvent[]): OpportunitiesDTO['regime'] {
  const r = currentRegime(ctx);
  let title = `حالة سوق الذهب: ${r.label}`;
  if (r.shock) {
    const ev = recentHighImpact(ctx, cal, ctx.cfg.model.regime.shockEventHours);
    const topic = ev ? (ctx.cfg.events.types[ev.type] as TypeDef | undefined)?.topic : undefined;
    title += topic ? ` بعد صدمة ${topic}` : ' بعد حركة حادة';
  }
  return { kind: r.kind, title, note: regimeNote(r.kind) };
}

function radar(ctx: Ctx, cal: CalendarEvent[]): OpportunitiesDTO['radar'] {
  const cfg = ctx.cfg.events.radar as {
    event: string; measure: string; measureShort: string; tag: string; span: number; defaultOffset: number; step: number; maxAbs: number;
    coefs: { name: string; perStep: number }[]; basis: string;
  };
  const now = ctx.clock.now();
  const ev = cal.find((e) => e.type === cfg.event && e.status === 'upcoming');
  if (!ev) return null;
  const release = (ctx.cfg.events.cpi.releases as { date: string; consensus: { coreMoM: number | null } }[]).find((r) => `cpi-${r.date}` === ev.id);
  const expected = release?.consensus.coreMoM;
  if (expected === null || expected === undefined) return null;
  const options = radarOptions(expected, cfg.step, cfg.span);
  const defaultIndex = Math.max(0, Math.min(options.length - 1, cfg.span + cfg.defaultOffset));
  const exp = options[cfg.span]!.label;
  return {
    eventId: ev.id,
    tag: cfg.tag,
    when: whenText(ev.at, now, ' '),
    measure: cfg.measure,
    expected,
    step: cfg.step,
    maxAbs: cfg.maxAbs,
    coefs: cfg.coefs,
    options,
    defaultIndex,
    footnote: `${cfg.basis}. المتوقع ${withLi(cfg.measureShort)} ${expected > 0 ? '+' : ''}${exp}.`,
  };
}

function moves(ctx: Ctx, cal: CalendarEvent[], current: number | null): OpportunitiesDTO['moves'] {
  const { barMaxPct, maxShown } = ctx.cfg.model.impliedMove;
  const now = ctx.clock.now();
  if (current === null) return [];
  return cal
    .filter((e) => e.status === 'upcoming' && e.pricedMovePct !== null)
    .slice(0, maxShown)
    .map((e) => {
      const p = e.pricedMovePct!;
      return {
        eventId: e.id,
        name: e.title,
        when: whenText(e.at, now, ' · '),
        pct: p,
        unusual: e.unusual,
        lo: current * (1 - p / 100),
        hi: current * (1 + p / 100),
        halfWidth: Math.min(50, (p / barMaxPct) * 50),
      };
    });
}

async function zones(ctx: Ctx, cal: CalendarEvent[], deviceId: string | null, current: number | null): Promise<ZoneDTO[]> {
  if (current === null) return [];
  const now = ctx.clock.now();
  const levels = levelsFor(ctx, 'gold');
  const own = deviceId
    ? await ctx.db
        .select({ id: alerts.id, target: alerts.target })
        .from(alerts)
        .where(and(eq(alerts.deviceId, deviceId), eq(alerts.metal, 'gold'), eq(alerts.enabled, true), isNull(alerts.triggeredAt)))
    : [];
  const ev = recentHighImpact(ctx, cal, 24);
  const spotAt = ctx.store.get().spot.gold?.at;
  const nowRow: ZoneDTO = {
    key: 'now',
    kind: 'now',
    label: 'السعر الآن',
    price: current,
    strength: 0,
    distPct: null,
    sub: ev ? `بعد ${ev.short}` : `آخر تحديث ${fmtTime(spotAt ?? now)}`,
    dir: null,
    alertId: null,
  };
  const row = (l: (typeof levels)[number]): ZoneDTO => ({
    key: `${l.kind}-${l.price}`,
    kind: l.kind,
    label: l.label,
    price: l.price,
    strength: l.strength,
    distPct: ((l.price - current) / current) * 100,
    sub: null,
    dir: l.price > current ? 'up' : 'down',
    alertId: own.find((a) => Math.abs(a.target - l.price) < 0.005)?.id ?? null,
  });
  const res = levels.filter((l) => l.kind === 'resistance').sort((a, b) => b.price - a.price);
  const sup = levels.filter((l) => l.kind === 'support').sort((a, b) => b.price - a.price);
  return [...res.map(row), nowRow, ...sup.map(row)];
}

function sensitivity(ctx: Ctx): OpportunitiesDTO['sensitivity'] {
  const s = ctx.store.get();
  const windowDays = ctx.cfg.model.stocks.sensitivityWindowDays;
  const rows = ctx.cfg.universe.sensitivityRows.flatMap((id) => {
    const st = ctx.cfg.universe.stocks.find((x) => x.id === id);
    const closes = s.stockCloses[id];
    if (!st || !closes?.length) return [];
    const c = factorCorrelations(closes, { oil: s.macro.brent, rates: s.macro.us10y, dollar: s.macro.dollar }, windowDays, ctx.cfg.model.stocks.corrMinDays);
    return [{ id, name: st.short, ...c }];
  });
  return { windowDays, rows };
}

function sentiment(ctx: Ctx): OpportunitiesDTO['sentiment'] {
  const cfg = ctx.cfg.sentiment as Record<string, { name: string; dir?: -1 | 0 | 1; value?: string; note?: string; asOf?: string; source: string; historyWeeks?: number }>;
  const m = ctx.cfg.model.sentiment;
  const s = ctx.store.get();
  const items: SentimentItemDTO[] = [];
  for (const id of ['centralBanks', 'etfFlows'] as const) {
    const c = cfg[id];
    if (!c || c.dir === undefined) continue;
    items.push({ id, name: c.name, note: c.note ?? '', value: c.value ?? '', dir: c.dir, asOf: c.asOf ?? null, source: c.source });
  }
  const spec = cfg.speculators;
  if (spec) {
    const hist = s.cot.slice(-(spec.historyWeeks ?? 156)).map((p) => p.value);
    const sig = cotSignal(hist, m.cotNeutralBand);
    items.push({ id: 'speculators', name: spec.name, note: sig.note, value: sig.value, dir: sig.dir, asOf: s.cot[s.cot.length - 1]?.date ?? null, source: spec.source });
  }
  const v = sentimentComposite(items.map((i) => ({ dir: i.dir, weight: m.weights[i.id] ?? 0 })));
  return { label: sentimentLabel(v, m.labels), markerPct: sentimentMarkerPct(v, m.markerScale), items };
}

export async function opportunitiesView(ctx: Ctx, deviceId: string | null): Promise<OpportunitiesDTO> {
  const cal = buildCalendar(ctx);
  const current = ctx.store.get().spot.gold?.price ?? null;
  const note = (ctx.cfg.sentiment as { sourcesNote?: string }).sourcesNote ?? '';
  return {
    meta: meta(ctx, ['spot', 'metalsHistory', 'macro', 'cot', 'saStocks', 'usStocks', 'config']),
    regime: regimeCard(ctx, cal),
    radar: radar(ctx, cal),
    current,
    moves: moves(ctx, cal, current),
    zones: await zones(ctx, cal, deviceId, current),
    sensitivity: sensitivity(ctx),
    sentiment: sentiment(ctx),
    sourcesNote: note ? `${ctx.mode === 'fixture' ? 'المصادر في التطبيق الفعلي' : 'المصادر'}: ${note}.` : '',
    updatedAt: new Date(ctx.clock.now()).toISOString(),
  };
}

