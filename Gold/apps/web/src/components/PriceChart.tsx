/**
 * رسم السعر كما في التصميم (منحنى ناعم، تدرج، خطا الدعم والمقاومة، مؤشر الحدث).
 * المسار التاريخي يُحسب مرة لكل تحميل للبيانات، والسعر اللحظي يحرّك "الذيل" ونقطة النهاية فقط.
 */
import { memo, useId, useMemo } from 'react';
import { areaPath, chartPoints, smoothPath, fmtNum, type HistoryDTO, type LevelDTO, type Metal } from '@meyar/core';
import { useBoxWidth, useElementWidth } from '../lib/useElementWidth';

/** ارتفاع الرسم: 160 كما في التصميم، وأعلى حين يتسع (الحاسوب) كي لا يبدو مسطحاً. */
const chartHeight = (w: number) => (w >= 600 ? 240 : 160);
const PT = 14;
const PB = 14;
const f = (n: number) => n.toFixed(1);

const Static = memo(function Static({ d, area, W, H, grad, accent }: { d: string; area: string; W: number; H: number; grad: string; accent: string }) {
  // خطوط الشبكة عند 20 و66 و112 من ارتفاع التصميم 160، بالنسبة نفسها لأي ارتفاع
  return (
    <>
      {[20, 66, 112].map((y) => (
        <line key={y} x1="0" y1={f((y * H) / 160)} x2={W} y2={f((y * H) / 160)} stroke="rgba(243,238,227,.07)" strokeDasharray="2 5" />
      ))}
      <path d={area} fill={`url(#${grad})`} />
      <path d={d} fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
});

export function PriceChart({ history, live, levels, metal, accent }: { history: HistoryDTO; live: number | null; levels: { resistance: LevelDTO | null; support: LevelDTO | null }; metal: Metal; accent: string }) {
  const [ref, W] = useElementWidth<HTMLDivElement>(350);
  const H = chartHeight(W);
  const [evRef, evW] = useBoxWidth<HTMLDivElement>(88);
  const grad = useId().replace(/:/g, '');
  const geo = useMemo(() => {
    const sc = chartPoints(history.values, W, H, PT, PB);
    const d = smoothPath(sc.pts);
    return { sc, d, area: areaPath(d, W, H) };
  }, [history.values, W, H]);
  const { sc } = geo;
  const span = sc.max - sc.min || 1;
  const inR = (v: number) => v <= sc.max + span * 0.02 && v >= sc.min - span * 0.02;
  const lvFmt = (v: number) => (metal === 'gold' ? fmtNum(v, 0) : v.toFixed(2));
  const last = sc.pts[sc.pts.length - 1]!;
  // ذيل لحظي: من آخر نقطة تاريخية إلى السعر الحالي، مع حصره داخل الرسم
  const liveY = live !== null && live !== history.last ? Math.min(H, Math.max(0, sc.yOf(live))) : null;
  const end: [number, number] = liveY !== null ? [W, liveY] : last;
  const ev = history.event ? sc.pts[history.event.index] : null;
  const res = levels.resistance && inR(levels.resistance.price) ? levels.resistance : null;
  const sup = levels.support && inR(levels.support.price) ? levels.support : null;

  return (
    <div ref={ref} dir="ltr" className="relative mt-3.5 pt-[30px]">
      {ev && history.event ? (
        <div
          ref={evRef}
          dir="rtl"
          data-testid="chart-event"
          className="absolute top-0.5 rounded-lg border border-down/40 bg-down/14 px-[9px] py-[3px] text-[11px] font-semibold whitespace-nowrap text-down"
          // متمركزة فوق خط الحدث، ومحصورة داخل عرض الرسم مهما طال نصها
          style={{ left: Math.max(0, Math.min(W - evW, ev[0] - evW / 2)) }}
        >
          {history.event.label}
        </div>
      ) : null}
      {res ? (
        <div dir="rtl" className="absolute left-0 rounded-[5px] bg-bg px-[5px] text-[10px] font-semibold text-down opacity-90" style={{ top: Math.round(30 + sc.yOf(res.price) - 15) }}>
          مقاومة {lvFmt(res.price)}
        </div>
      ) : null}
      {sup ? (
        <div dir="rtl" className="absolute left-0 rounded-[5px] bg-bg px-[5px] text-[10px] font-semibold text-up opacity-90" style={{ top: Math.round(30 + sc.yOf(sup.price) + 3) }}>
          دعم {lvFmt(sup.price)}
        </div>
      ) : null}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role="img" aria-label={`الرسم البياني للسعر: ${history.label}، من ${fmtNum(history.first, 2)} إلى ${fmtNum(history.last, 2)}`}>
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.3" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {res ? <line x1="0" y1={f(sc.yOf(res.price))} x2={W} y2={f(sc.yOf(res.price))} stroke="#F2925F" strokeDasharray="6 4" opacity="0.9" /> : null}
        {sup ? <line x1="0" y1={f(sc.yOf(sup.price))} x2={W} y2={f(sc.yOf(sup.price))} stroke="#74D4A6" strokeDasharray="6 4" opacity="0.9" /> : null}
        <Static d={geo.d} area={geo.area} W={W} H={H} grad={grad} accent={accent} />
        {liveY !== null ? <path d={`M${f(last[0])},${f(last[1])} L${f(W)},${f(liveY)}`} fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" /> : null}
        {ev ? (
          <>
            <line x1={f(ev[0])} y1="-4" x2={f(ev[0])} y2={H} stroke="#F2925F" strokeDasharray="3 3" />
            <circle cx={f(ev[0])} cy={f(ev[1])} r="4.5" fill="#0A0907" stroke="#F2925F" strokeWidth="2" />
          </>
        ) : null}
        <circle className="halo" cx={f(end[0])} cy={f(end[1])} r="10" fill={accent} />
        <circle cx={f(end[0])} cy={f(end[1])} r="4.5" fill={accent} stroke="#0A0907" strokeWidth="2" />
      </svg>
      <div className="tnum mt-2 flex justify-between text-[11px] text-faint">
        {history.xLabels.map((x, i) => (
          <span key={i}>{x}</span>
        ))}
      </div>
    </div>
  );
}
