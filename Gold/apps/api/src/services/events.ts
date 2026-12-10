/** تقويم الأحداث: اجتماعات الفيدرالي ومحاضرها وبيانات التضخم، بتوقيت الرياض مع الوقت الأصلي بـ UTC. */
import {
  etToUtc, fmtNum, fmtTime, fmtUtcTime, fmtWeekdayTime, impliedEventMovePct, lastFedChange, minutesRelease,
  monthName, pct, rateRange, zonedParts, MONTHS_AR, type EventDTO, type EventsDTO, type EventType,
} from '@meyar/core';
import type { Ctx } from '../context';
import { meta } from './meta';

export interface CalendarEvent extends EventDTO {
  at: number;
  /** القيم المتوقعة الخام (للودجت): headlineMoM/coreMoM للتضخم، وdecision لقرار الفيدرالي. */
  expect: Record<string, number | string | null>;
  /** القراءات الفعلية الخام بعد الصدور (headlineMoM/coreMoM للتضخم، مقرّبة كما تُنشر). */
  actual: Record<string, number | null>;
}

interface TypeDef {
  category: 'cpi' | 'fed';
  impact: 1 | 2 | 3;
  title: string;
  short: string;
  moveMultiplier: number;
  typicalMovePct: number;
  scenarios: EventDTO['scenarios'] | Record<string, EventDTO['scenarios']>;
  note: string;
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
const ymMonth = (ym: string) => monthName(Number(ym.slice(5, 7)) - 1);
const HOUR = 3600_000;

/** آخر سعر عند الوقت t أو قبله. */
export function priceAt(ticks: { at: number; price: number }[], t: number): number | null {
  let v: number | null = null;
  for (const x of ticks) {
    if (x.at > t) break;
    v = x.price;
  }
  return v;
}

/** حركة الذهب بعد الحدث: من آخر سعر قبله إلى السعر بعد 10 دقائق، وإلا تغير يوم الحدث. */
export function goldReaction(ctx: Ctx, at: number): { pct: number; text: string } | null {
  const s = ctx.store.get();
  const ticks = s.ticks.gold;
  if (ticks.length && ticks[0]!.at < at - 60_000 && ticks[ticks.length - 1]!.at >= at + 10 * 60_000) {
    const before = priceAt(ticks, at - 1);
    const after = priceAt(ticks, at + 10 * 60_000);
    if (before && after) {
      const p = (after / before - 1) * 100;
      return { pct: p, text: `${pct(p)} خلال دقائق` };
    }
  }
  const d = new Date(at).toISOString().slice(0, 10);
  const bars = s.daily.gold;
  const i = bars.findIndex((b) => b.date === d);
  if (i > 0) {
    const p = (bars[i]!.close / bars[i - 1]!.close - 1) * 100;
    return { pct: p, text: `${pct(p)} يوم الحدث` };
  }
  return null;
}

const addDays = (ymd: string, n: number) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

function cpiMoM(series: { date: string; value: number }[], refMonth?: string): number | null {
  const idx = refMonth ? series.findIndex((p) => p.date.startsWith(refMonth)) : series.length - 1;
  if (idx < 1) return null;
  return (series[idx]!.value / series[idx - 1]!.value - 1) * 100;
}

export function buildCalendar(ctx: Ctx): CalendarEvent[] {
  const cfg = ctx.cfg.events;
  const types = cfg.types as Record<EventType, TypeDef>;
  const s = ctx.store.get();
  const now = ctx.clock.now();
  const gvzSeries = s.macro.gvz.map((p) => p.value);
  const gvz = gvzSeries[gvzSeries.length - 1] ?? null;
  const unusualRatio = ctx.cfg.model.impliedMove.unusualRatio;
  const fed = s.macro.fedTarget;
  const cur = fed[fed.length - 1];
  const curRange = cur ? rateRange(cur.lower, cur.upper) : 'غير متاح';

  // مواعيد الموقع الرسمي أولاً، ثم ما في الإعداد ولم يظهر فيه؛ والتوقعات والتصويت من الإعداد لكل اجتماع.
  type CfgMeeting = { start: string; decision: string; expected?: string | null; vote?: string | null; note?: string | null };
  const cfgMeetings = cfg.fomc.meetings as CfgMeeting[];
  const meetings: CfgMeeting[] = [...s.fomc, ...cfgMeetings.filter((c) => !s.fomc.some((m) => m.decision === c.decision))].map((m) => ({
    ...cfgMeetings.find((c) => c.decision === m.decision),
    ...m,
  }));
  const decisions = meetings.map((m) => ({ ...m, at: etToUtc(m.decision, cfg.fomc.decisionTimeET).getTime() })).sort((a, b) => a.at - b.at);
  const nextFomc = decisions.find((d) => d.at > now);
  const lastFomc = [...decisions].reverse().find((d) => d.at <= now);

  const base = (type: EventType, id: string, at: number, title: string, extra: Partial<CalendarEvent>): CalendarEvent => {
    const t = types[type];
    const p = zonedParts(at);
    const priced = gvz !== null ? impliedEventMovePct(gvz, t.moveMultiplier) : null;
    return {
      id,
      type,
      category: t.category,
      impact: t.impact,
      title,
      short: t.short,
      startsAt: new Date(at).toISOString(),
      at,
      status: at <= now ? 'released' : 'upcoming',
      day: String(p.day),
      month: MONTHS_AR[p.month - 1]!,
      when: fmtWeekdayTime(at),
      whenUtc: fmtUtcTime(at),
      rows: [],
      scenarios: [],
      note: '',
      pricedMovePct: priced !== null ? Math.round(priced * 10) / 10 : null,
      typicalMovePct: t.typicalMovePct,
      unusual: priced !== null && priced > t.typicalMovePct * unusualRatio,
      goldMovePct: null,
      expect: {},
      actual: {},
      ...extra,
    };
  };

  const out: CalendarEvent[] = [];
  const projection = s.macro.fedProjection;
  const signalText = (() => {
    if (!cur || !projection) return 'غير متاح';
    const diff = projection.median - (cur.lower + cur.upper) / 2;
    const n = Math.round(Math.abs(diff) / 0.25);
    if (n === 0) return `تثبيت في ${projection.year}`;
    const hike = diff > 0;
    const word = hike ? (n === 1 ? 'رفعة واحدة' : n === 2 ? 'رفعتان' : `${n} رفعات`) : n === 1 ? 'خفض واحد' : n === 2 ? 'خفضان' : `${n} تخفيضات`;
    return `${word} في ${projection.year}`;
  })();

  // قرارات الفيدرالي
  const fomcT = types.fomc;
  for (const d of decisions) {
    const released = d.at <= now;
    const stance = released ? null : fedStanceFor(ctx);
    const scen = Array.isArray(fomcT.scenarios) ? fomcT.scenarios : fomcT.scenarios[stance ?? 'holding'] ?? [];
    const pm = zonedParts(d.at);
    const press = etToUtc(d.decision, ctx.cfg.events.fomc.pressTimeET);
    if (released) {
      // FRED يؤرخ التغيير بيوم سريانه (اليوم التالي للقرار عادة)
      const effBy = addDays(d.decision, cfg.fomc.effectiveLagDays);
      const change = fed.find((f) => f.date >= d.decision && f.date <= effBy);
      const prev = change ? fed[fed.indexOf(change) - 1] : undefined;
      const inForce = [...fed].reverse().find((f) => f.date <= d.decision);
      const known = !!change || (s.macro.fedAsOf !== null && s.macro.fedAsOf > d.decision);
      const actual =
        change && prev
          ? `${change.upper > prev.upper ? 'رفع إلى' : change.upper < prev.upper ? 'خفض إلى' : 'تثبيت عند'} ${rateRange(change.lower, change.upper)}`
          : !inForce
            ? 'غير متاح'
            : known
              ? `تثبيت عند ${rateRange(inForce.lower, inForce.upper)}`
              : 'بانتظار المصدر';
      const react = goldReaction(ctx, d.at);
      out.push(
        base('fomc', `fomc-${d.decision}`, d.at, `قرار الفيدرالي · ${MONTHS_AR[pm.month - 1]}`, {
          rows: [
            { k: 'المتوقع', v: d.expected ?? 'غير متاح' },
            { k: 'الفعلي', v: actual },
            ...(d.vote ? [{ k: 'التصويت', v: d.vote }] : []),
            { k: 'أثره على الذهب', v: react?.text ?? 'غير متاح' },
          ],
          note: d.note ?? fomcT.note,
          goldMovePct: react?.pct ?? null,
          expect: { decision: d.expected ?? null },
        }),
      );
    } else {
      out.push(
        base('fomc', `fomc-${d.decision}`, d.at, fomcT.title, {
          rows: [
            { k: 'سعر الفائدة الحالي', v: curRange },
            { k: 'إشارة الفيدرالي', v: signalText },
            { k: 'موعد القرار', v: `${fmtTime(d.at)} الرياض` },
            { k: 'المؤتمر الصحفي', v: `${fmtTime(press)} الرياض` },
          ],
          scenarios: scen,
          note: fomcT.note,
          expect: { decision: d.expected ?? null },
        }),
      );
    }
  }

  // محاضر الاجتماعات
  const minT = types.minutes;
  for (const d of decisions) {
    const at = minutesRelease(d.decision, cfg.fomc.minutesLagDays, cfg.fomc.minutesTimeET).getTime();
    if (at <= now && now - at > 21 * 24 * HOUR) continue;
    const meetingMonth = MONTHS_AR[zonedParts(d.at).month - 1]!;
    const weeks = Math.round(cfg.fomc.minutesLagDays / 7);
    out.push(
      base('minutes', `minutes-${d.decision}`, at, fill(minT.title, { meetingMonth }), {
        rows: [
          { k: 'آخر قرار', v: curRange },
          ...(d.vote ? [{ k: 'التصويت', v: d.vote }] : []),
          { k: 'يصدر بعد القرار بـ', v: weeks === 3 ? '3 أسابيع' : `${fmtNum(cfg.fomc.minutesLagDays)} يوماً` },
          { k: 'يكشف', v: `نقاش الأعضاء حول ${projection?.year ?? zonedParts(at).year + 1}` },
        ],
        scenarios: Array.isArray(minT.scenarios) ? minT.scenarios : [],
        note: minT.note,
      }),
    );
  }

  // التضخم
  const cpiT = types.cpi;
  // مواعيد BLS (الحي) ثم ما في الإعداد ولم يظهر فيها؛ والتوقعات والقراءات اليدوية من الإعداد لكل تاريخ.
  type CfgRelease = { date: string; refMonth: string; consensus?: { headlineMoM: number | null; coreMoM: number | null }; actual?: { headlineMoM: number; coreMoM: number } };
  const cfgReleases = cfg.cpi.releases as CfgRelease[];
  const releases = [...s.cpiReleases, ...cfgReleases.filter((c) => !s.cpiReleases.some((b) => b.date === c.date))].map((r) => {
    const c = cfgReleases.find((x) => x.date === r.date);
    return { ...c, ...r, consensus: c?.consensus ?? { headlineMoM: null, coreMoM: null }, actual: c?.actual };
  });
  for (const r of releases) {
    const at = etToUtc(r.date, cfg.cpi.releaseTimeET).getTime();
    const refMonth = ymMonth(r.refMonth);
    const nextFomcMonth = nextFomc ? MONTHS_AR[zonedParts(nextFomc.at).month - 1]! : '';
    const title = fill(cpiT.title, { refMonth });
    const prevRef = (() => {
      const [y, m] = r.refMonth.split('-').map(Number) as [number, number];
      const d = new Date(Date.UTC(y, m - 2, 1));
      return d.toISOString().slice(0, 7);
    })();
    const prevCore = cpiMoM(s.macro.cpiCore, prevRef);
    if (at <= now) {
      const actualCore = r.actual?.coreMoM ?? cpiMoM(s.macro.cpiCore, r.refMonth);
      const actualHead = r.actual?.headlineMoM ?? cpiMoM(s.macro.cpiHeadline, r.refMonth);
      const react = goldReaction(ctx, at);
      out.push(
        base('cpi', `cpi-${r.date}`, at, title, {
          rows: [
            { k: 'الأساسي · المتوقع', v: r.consensus.coreMoM !== null ? pct(r.consensus.coreMoM, 1, '+') : 'غير متاح' },
            { k: 'الأساسي · الفعلي', v: actualCore !== null ? pct(actualCore, 1, '+') : 'بانتظار المصدر' },
            { k: 'العام · الفعلي', v: actualHead !== null ? pct(actualHead, 1, '+') : 'بانتظار المصدر' },
            { k: 'أثره على الذهب', v: react?.text ?? 'غير متاح' },
          ],
          note: fill(cpiT.note, { nextFomcMonth }),
          goldMovePct: react?.pct ?? null,
          expect: { headlineMoM: r.consensus.headlineMoM, coreMoM: r.consensus.coreMoM },
          actual: { headlineMoM: round1(actualHead), coreMoM: round1(actualCore) },
        }),
      );
    } else {
      const sinceFomc = lastFomc ? Math.floor((at - lastFomc.at) / HOUR) : null;
      out.push(
        base('cpi', `cpi-${r.date}`, at, title, {
          rows: [
            { k: 'المؤشر العام · شهري (المتوقع)', v: r.consensus.headlineMoM !== null ? pct(r.consensus.headlineMoM, 1, '+') : 'غير متاح' },
            { k: 'الأساسي · شهري (المتوقع)', v: r.consensus.coreMoM !== null ? pct(r.consensus.coreMoM, 1, '+') : 'غير متاح' },
            { k: 'الأساسي · القراءة السابقة', v: prevCore !== null ? pct(prevCore, 1, '+') : 'غير متاح' },
            sinceFomc !== null && sinceFomc <= 7 * 24
              ? { k: 'يصدر بعد قرار الفائدة بـ', v: `${sinceFomc} ساعة تقريباً` }
              : { k: 'سعر الفائدة الحالي', v: curRange },
          ],
          scenarios: Array.isArray(cpiT.scenarios) ? cpiT.scenarios : [],
          note: fill(cpiT.note, { nextFomcMonth }),
          expect: { headlineMoM: r.consensus.headlineMoM, coreMoM: r.consensus.coreMoM },
        }),
      );
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

function fedStanceFor(ctx: Ctx): 'hiking' | 'cutting' | 'holding' {
  const fed = ctx.store.get().macro.fedTarget;
  const ch = lastFedChange(fed);
  if (!ch) return 'holding';
  const ageDays = (ctx.clock.now() - Date.parse(ch.date)) / 86400000;
  if (ageDays > 180) return 'holding';
  return ch.to.upper > ch.from.upper ? 'hiking' : 'cutting';
}

/** القادمة خلال horizonDays (أولها البطل) والتي صدرت خلال آخر recentDays. */
export function eventsView(ctx: Ctx, reminders: string[]): EventsDTO {
  const now = ctx.clock.now();
  const all = buildCalendar(ctx);
  const strip = ({ at: _a, expect: _x, actual: _y, ...e }: CalendarEvent): EventDTO => e;
  return {
    meta: meta(ctx, ['fomc', 'config', 'macro', 'ticks']),
    upcoming: all.filter((e) => e.at > now && e.at - now <= ctx.cfg.events.horizonDays * 24 * HOUR).map(strip),
    past: all.filter((e) => e.at <= now && now - e.at <= ctx.cfg.events.recentDays * 24 * HOUR).reverse().map(strip),
    remindMinutes: ctx.cfg.app.alerts.beforeEventMinutes,
    reminders,
  };
}


/** عنوان النتيجة ونص أثرها على الذهب لحدث صدر (بطاقة الرئيسية وإشعار الصدور). */
export function resultSummary(e: CalendarEvent): { title: string; text: string } {
  const actual = e.rows.find((r) => r.k === 'الفعلي')?.v;
  const title =
    e.type === 'fomc' && actual
      ? `الفيدرالي ${actual.replace(/^رفع إلى/, 'رفع الفائدة إلى').replace(/^خفض إلى/, 'خفض الفائدة إلى').replace(/^تثبيت عند/, 'ثبّت الفائدة عند')}`
      : `${e.short}: صدرت النتيجة`;
  const m = e.goldMovePct;
  const fast = e.rows.find((r) => r.k === 'أثره على الذهب')?.v.includes('دقائق');
  const text = m === null ? 'تابع أثر النتيجة على الذهب في صفحة الأحداث' : `الذهب ${m < 0 ? 'هبط' : 'صعد'} ${fmtNum(Math.abs(m), 1)}% ${fast ? 'خلال دقائق من القرار' : 'يوم الحدث'}`;
  return { title, text };
}
