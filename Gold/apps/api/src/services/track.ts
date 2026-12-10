/** سجل الأداء: نسبة الصدق، عامل الربح، أكبر تراجع، المنحنى مقابل الشراء والاحتفاظ، والإشارات الأخيرة. */
import { buyHoldCurve, exitText, fmtDayMonth, maxDrawdown, pct, regimeHitRates, trackMetrics, type TrackPeriodDTO, type TrackRecordDTO, type TrackSummaryDTO } from '@meyar/core';
import type { Ctx } from '../context';
import { meta } from './meta';
import type { BacktestSignal } from './model';
import { trackSignals } from './signals';

const REGIMES = [
  { kind: 'up', name: 'اتجاه صاعد' },
  { kind: 'down', name: 'اتجاه هابط' },
  { kind: 'range', name: 'تذبذب عرضي' },
] as const;

function insight(def: { label: string; days: number | null }, n: number, st: number, bh: number): string {
  if (n === 0) return 'لا توجد إشارات مكتملة في هذه الفترة بعد.';
  const when = def.days ? `خلال ${def.label}` : def.label;
  if (st >= bh && bh < 0) return `${when} تراجع الذهب ${pct(bh)}، بينما ${st >= 0 ? 'حققت' : 'سجّلت'} الإشارات ${pct(st)} لأنها خففت التعرض أثناء الهبوط.`;
  if (st >= bh) return `${when} تفوقت الإشارات على الشراء والاحتفاظ: ${pct(st)} مقابل ${pct(bh)}.`;
  return `${when} تأخرت الإشارات عن الشراء والاحتفاظ (${pct(st)} مقابل ${pct(bh)}). نعرض ذلك بوضوح لأن الشفافية أهم من الأرقام الجميلة.`;
}

function periodOf(ctx: Ctx, sigs: BacktestSignal[], def: { key: 'q' | 'y' | 'all'; label: string; days: number | null }): TrackPeriodDTO {
  const bars = ctx.store.get().daily.gold;
  const nPts = ctx.cfg.app.trackRecord.curvePoints;
  const firstSignal = sigs[0]?.issuedAt.slice(0, 10);
  const fromIdx = def.days ? Math.max(0, bars.length - 1 - def.days) : Math.max(0, bars.findIndex((b) => b.date >= (firstSignal ?? bars[0]!.date)));
  const from = bars[fromIdx]?.date ?? bars[0]!.date;
  const done = sigs.filter((s) => s.returnPct !== null && s.exitAt && s.exitAt >= from).sort((a, b) => (a.exitAt ?? '').localeCompare(b.exitAt ?? ''));
  const rets = done.map((s) => s.returnPct!);
  const m = trackMetrics(rets);
  const window = bars.slice(fromIdx);
  // منحنى زمني: عائد الإشارات التراكمي عند كل تاريخ، والشراء والاحتفاظ من سعر الذهب
  const bh = buyHoldCurve(window.map((b) => b.close));
  const stByDate: number[] = [];
  let eq = 1;
  let j = 0;
  for (const b of window) {
    while (j < done.length && done[j]!.exitAt! <= b.date) eq *= 1 + done[j++]!.returnPct! / 100;
    stByDate.push((eq - 1) * 100);
  }
  const pick = (xs: number[]) => Array.from({ length: nPts }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (nPts - 1))] ?? 0);
  const st = m.total;
  const bhTotal = bh[bh.length - 1] ?? 0;
  return {
    key: def.key,
    label: def.label,
    from,
    hit: m.hit,
    pf: Number.isFinite(m.pf) ? m.pf : null,
    maxDD: Math.min(m.maxDD, maxDrawdown(stByDate)),
    n: m.n,
    strategy: st,
    buyHold: bhTotal,
    stCurve: pick(stByDate),
    bhCurve: pick(bh),
    insight: insight(def, m.n, st, bhTotal),
    backtestShare: done.length ? done.filter((s) => s.source === 'backtest').length / done.length : 0,
  };
}

export function trackView(ctx: Ctx): TrackRecordDTO {
  const sigs = trackSignals(ctx);
  const p = ctx.cfg.model.signals;
  const periods = ctx.cfg.app.trackRecord.periods.map((d) => periodOf(ctx, sigs, d));
  const rates = regimeHitRates(sigs);
  const latest = [...sigs].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)).slice(0, ctx.cfg.app.trackRecord.latestSignals);
  return {
    meta: meta(ctx, ['metalsHistory', 'macro']),
    periods,
    regimes: REGIMES.map((r) => ({ kind: r.kind, name: r.name, hit: rates[r.kind], n: sigs.filter((s) => s.regime === r.kind && s.returnPct !== null).length })),
    signals: latest.map((s) => ({
      id: s.id,
      title: s.title,
      sub: `${fmtDayMonth(s.issuedAt.slice(0, 10))} · ${exitText(s.exitReason, p.holdDays)}`,
      returnPct: s.returnPct ?? null,
      source: s.source,
    })),
    launchDate: ctx.cfg.app.launchDate,
    rules: { holdDays: p.holdDays, stopAtr: p.stopAtr, targetAtr: p.targetAtr, costBps: p.costBps },
  };
}

export function trackSummary(ctx: Ctx, key: 'q' | 'y' | 'all' = 'y'): TrackSummaryDTO | null {
  const def = ctx.cfg.app.trackRecord.periods.find((p) => p.key === key);
  if (!def) return null;
  const per = periodOf(ctx, trackSignals(ctx), def);
  return { label: per.label, hit: per.hit, pf: per.pf, maxDD: per.maxDD, n: per.n };
}
