/**
 * شاشة الأسهم: الجلسات بتوقيت الرياض، محركات الجلسة، وأفضل 10 فرص شراء بخطة صفقة.
 * الترتيب يعتمد على الفائدة والنفط والدولار والزخم والسيولة فقط — لا يدخل الذهب في أي حساب.
 */
import {
  factorCorrelations, fmtDayMonth, fmtNum, fmtTime, macroTrends, scoreStocks, scoreTier, sectorStrength, sessionWindow, topPicks, zonedParts,
  type CorporateRowDTO, type MacroTrends, type SessionDTO, type StockDTO, type StockInput, type StocksDTO,
} from '@meyar/core';
import type { Ctx } from '../context';
import { buildCalendar } from './events';
import { meta } from './meta';

const DAY = 86400_000;

function dur(min: number): string {
  if (min === 30) return 'بنصف ساعة';
  if (min === 60) return 'بساعة';
  if (min === 90) return 'بساعة ونصف';
  if (min === 120) return 'بساعتين';
  return min % 60 === 0 ? `بـ ${min / 60} ساعات` : `بـ ${min} دقيقة`;
}

/** حالة الجلسة اليوم: مفتوحة، تفتح لاحقاً، أو مغلقة. */
export function sessions(ctx: Ctx): SessionDTO[] {
  const now = ctx.clock.now();
  const s = ctx.store.get();
  const out: SessionDTO[] = [];
  for (const market of ['sa', 'us'] as const) {
    const def = ctx.cfg.app.sessions[market];
    // جلسة اليوم أو القادمة: إن انتهت جلسة اليوم نعرض موعد جلسة الغد بالأوقات نفسها
    let w = sessionWindow(def, new Date(now));
    if (now >= w.close.getTime()) w = sessionWindow(def, new Date(now + DAY));
    const today = zonedParts(now).day === zonedParts(w.open).day;
    const state: SessionDTO['state'] = w.isOpen ? 'open' : w.isTradingDay && today && now < w.open.getTime() ? 'later' : 'closed';
    let note = 'بتوقيت الرياض';
    if (market === 'sa') {
      const idx = s.indices.tasi;
      if (idx?.last) {
        const name = ctx.cfg.app.sessions.sa.indexName;
        note = state === 'open' || !idx.asOf ? `${name} ${fmtNum(idx.last)}` : `${name} ${fmtNum(idx.last)} · إغلاق ${fmtDayMonth(idx.asOf)}`;
      }
    }
    out.push({
      market,
      name: def.name,
      label: `الجلسة ${w.label}`,
      times: [w.openText, w.midText, w.closeText],
      state,
      stateText: state === 'open' ? 'مفتوحة الآن' : state === 'later' ? `تفتح ${w.openText}` : 'مغلقة اليوم',
      note,
    });
  }
  return out;
}

function trends(ctx: Ctx): MacroTrends {
  const s = ctx.store.get();
  const now = ctx.clock.now();
  const t = macroTrends({ us10y: s.macro.us10y, fedTarget: s.macro.fedTarget, brent: s.macro.brent, dollar: s.macro.dollar, now: new Date(now) }, ctx.cfg.model.stocks.trends);
  const today = zonedParts(now);
  const ev = buildCalendar(ctx).find((e) => e.impact === 3 && e.status === 'upcoming' && zonedParts(e.at).day === today.day && e.at - now < DAY);
  return { ...t, eventToday: ev ? { title: ev.short } : null };
}

/** سطور "محركات جلسة اليوم": حدث اليوم وعلاقته بافتتاح السوق الأمريكية، وأثر آخر قرار فائدة. */
function sessionDrivers(ctx: Ctx, strong: string[], weak: string[]): string[] {
  const now = ctx.clock.now();
  const out: string[] = [];
  const cal = buildCalendar(ctx);
  const today = zonedParts(now).day;
  const ev = cal.find((e) => e.impact === 3 && e.status === 'upcoming' && e.at - now < DAY && zonedParts(e.at).day === today);
  if (ev) {
    let w = sessionWindow(ctx.cfg.app.sessions.us, new Date(ev.at));
    if (ev.at >= w.close.getTime()) w = sessionWindow(ctx.cfg.app.sessions.us, new Date(ev.at + DAY));
    const rel =
      ev.at < w.open.getTime()
        ? `قبل افتتاح السوق الأمريكية ${dur(Math.round((w.open.getTime() - ev.at) / 60_000))}`
        : 'خلال جلسة السوق الأمريكية';
    out.push(`${ev.short} ${fmtTime(ev.at)}، ${rel}`);
  }
  const s = ctx.store.get();
  const last = cal.filter((e) => e.type === 'fomc' && e.status === 'released' && now - e.at <= 3 * DAY).at(-1);
  if (last) {
    const date = last.startsAt.slice(0, 10);
    const fed = s.macro.fedTarget;
    const i = fed.findIndex((f) => f.date >= date);
    const move = i > 0 ? fed[i]!.upper - fed[i - 1]!.upper : 0;
    const verb = move > 0 ? 'رفع' : move < 0 ? 'خفض' : 'تثبيت';
    const dayNum = (t: number) => {
      const z = zonedParts(t);
      return Date.UTC(z.year, z.month - 1, z.day) / DAY;
    };
    const days = dayNum(now) - dayNum(last.at);
    const when = days <= 0 ? 'اليوم' : days === 1 ? 'أمس' : `قبل ${days} أيام`;
    const parts: string[] = [];
    if (strong.length) parts.push(`${strong.join(' و')} أقوى`);
    if (weak.length) parts.push(`${weak.slice(0, 2).join(' و')} تحت الضغط`);
    out.push(`أثر ${verb} الفائدة ${when}${parts.length ? ': ' + parts.join('، و') : ''}`);
  }
  return out;
}

function corporate(ctx: Ctx): CorporateRowDTO[] {
  const c = ctx.cfg.corporate;
  const byId = new Map(ctx.cfg.universe.stocks.map((s) => [s.id, s]));
  const rows: CorporateRowDTO[] = [];
  for (const d of [...c.dividends].sort((a, b) => b.announced.localeCompare(a.announced))) {
    const st = byId.get(d.stock);
    if (!st) continue;
    const y = d.announced.slice(0, 4);
    rows.push({
      kind: 'dividend',
      title: `${st.short} · توزيع نقدي ${fmtNum(d.amount, 2)} ${d.currency === 'SAR' ? 'ريال' : 'دولار'} للسهم`,
      sub: `أُعلن ${fmtDayMonth(d.announced)} ${y}${d.note ? ' · ' + d.note : ''}`,
    });
  }
  for (const a of c.assemblies) {
    const st = byId.get(a.stock);
    if (st) rows.push({ kind: 'assembly', title: `${st.short} · جمعية عمومية`, sub: `${fmtDayMonth(a.date)}${a.note ? ' · ' + a.note : ''}` });
  }
  return [...rows, ...c.rows];
}

const caches = new WeakMap<Ctx, { key: string; value: StocksDTO }>();

export function stocksView(ctx: Ctx): StocksDTO {
  const key = `${ctx.store.version}:${Math.floor(ctx.clock.now() / 60_000)}`;
  const hit = caches.get(ctx);
  if (hit?.key === key) return hit.value;
  const s = ctx.store.get();
  const p = ctx.cfg.model.stocks;
  const macro = trends(ctx);
  const inputs: StockInput[] = ctx.cfg.universe.stocks.map((u) => {
    const q = s.stocks[u.id];
    const closes = s.stockCloses[u.id];
    const corr = closes?.length ? factorCorrelations(closes, { oil: s.macro.brent, rates: s.macro.us10y, dollar: s.macro.dollar }, p.corrWindowDays, p.corrMinDays) : null;
    return {
      id: u.id,
      name: u.name,
      ticker: u.id,
      market: u.market,
      sector: u.sector,
      last: q?.last ?? null,
      changePct: q?.changePct ?? null,
      atr: q?.atr ?? null,
      rsi: q?.rsi ?? null,
      perfW: q?.perfW ?? null,
      relVolume: q?.relVolume ?? null,
      avgValue: q?.avgValue ?? null,
      sma20: q?.sma20 ?? null,
      sma50: q?.sma50 ?? null,
      corr: corr ? { oil: corr.oil ?? undefined, rates: corr.rates ?? undefined, dollar: corr.dollar ?? undefined } : null,
    };
  });
  const picks = topPicks(scoreStocks(inputs, ctx.cfg.sectors, macro, p), p.topN);
  const { strong, weak } = sectorStrength(ctx.cfg.sectors, macro, p);
  const items: StockDTO[] = picks.map((x) => ({
    id: x.id,
    rank: x.rank!,
    name: x.name,
    ticker: x.ticker,
    market: x.market,
    sector: ctx.cfg.sectors[x.sector]!.label,
    currency: x.market === 'sa' ? 'SAR' : 'USD',
    last: x.last,
    score: x.score,
    tier: scoreTier(x.score, p.ringTiers),
    confidence: x.confidence,
    expPct: x.expPct,
    tgtPct: x.tgtPct,
    stopPct: x.stopPct,
    rr: x.rr,
    tag: x.tag,
    reasons: x.reasons,
    risk: x.risk,
    parts: { event: x.eventScore, momentum: x.momentumScore, plan: x.planScore },
  }));
  const asOf = Math.max(0, ...Object.values(s.stocks).map((q) => q.asOf ?? 0));
  const value: StocksDTO = {
    meta: meta(ctx, ['saStocks', 'usStocks', 'macro', 'fomc']),
    sessions: sessions(ctx),
    drivers: sessionDrivers(ctx, strong, weak),
    strong,
    weak,
    items,
    weights: p.weights,
    corporate: corporate(ctx),
    asOf: asOf ? new Date(asOf).toISOString() : null,
  };
  caches.set(ctx, { key, value });
  return value;
}
