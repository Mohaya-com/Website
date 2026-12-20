import type { CurvePoint, RollupPoint } from "@murshid/core/reporting";

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * Planned against actual maturity for a framework (PLAN 5.1): the planned curve dashed, the
 * actual one solid, a marker for today. Time runs with the reading direction (right to left in
 * Arabic). The chart is an image with a text summary; the numbers are also on the page.
 */
export function PlanChart({
  planned,
  actual,
  start,
  deadline,
  today,
  rtl,
  label,
  startLabel,
  deadlineLabel,
}: {
  planned: CurvePoint[];
  actual: CurvePoint[];
  start: string;
  deadline: string;
  today: string;
  rtl: boolean;
  label: string;
  startLabel: string;
  deadlineLabel: string;
}) {
  const W = 560;
  const H = 180;
  const PAD = { top: 10, bottom: 22, side: 26 };
  const t0 = ms(start);
  const t1 = Math.max(ms(deadline), ms(today), t0 + DAY);
  const x = (d: string) => {
    const f = (ms(d) - t0) / (t1 - t0);
    const px = PAD.side + Math.max(0, Math.min(1, f)) * (W - 2 * PAD.side);
    return rtl ? W - px : px;
  };
  const y = (level: number) => PAD.top + (1 - level / 5) * (H - PAD.top - PAD.bottom);
  const path = (points: CurvePoint[]) => {
    let d = "";
    let pen = false;
    for (const p of points) {
      if (p.level === null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(p.date).toFixed(1)},${y(p.level).toFixed(1)} `;
      pen = true;
    }
    return d.trim();
  };
  const tx = x(today);
  return (
    // The SVG is laid out left to right whatever the page direction (the code mirrors x itself);
    // an inherited `direction: rtl` would flip every text-anchor and clip the date labels.
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label} style={{ direction: "ltr" }}>
      {[0, 1, 2, 3, 4, 5].map((l) => (
        <g key={l}>
          <line x1={PAD.side} x2={W - PAD.side} y1={y(l)} y2={y(l)} stroke="#e2e8f0" />
          <text x={rtl ? W - 6 : 6} y={y(l) + 4} fontSize="10" fill="#64748b" textAnchor={rtl ? "end" : "start"}>
            {l}
          </text>
        </g>
      ))}
      <line x1={tx} x2={tx} y1={PAD.top} y2={H - PAD.bottom} stroke="#94a3b8" strokeDasharray="2 3" />
      <path d={path(planned)} fill="none" stroke="#64748b" strokeWidth={2} strokeDasharray="6 4" />
      <path d={path(actual)} fill="none" stroke="#0f766e" strokeWidth={2.5} />
      {actual.length && actual.at(-1)!.level !== null ? <circle cx={x(actual.at(-1)!.date)} cy={y(actual.at(-1)!.level!)} r={3.5} fill="#0f766e" /> : null}
      {/* Dates take the page's direction (an Arabic date carries direction marks), so "start"
          is the side the plan starts on and "end" the side it ends on, in either language. */}
      <text x={x(start)} y={H - 6} fontSize="10" fill="#64748b" direction={rtl ? "rtl" : "ltr"} textAnchor="start">
        {startLabel}
      </text>
      <text x={x(deadline)} y={H - 6} fontSize="10" fill="#64748b" direction={rtl ? "rtl" : "ltr"} textAnchor="end">
        {deadlineLabel}
      </text>
    </svg>
  );
}

/** A small trend line for a daily rollup series, oldest first. */
export function Sparkline({ points, label, rtl, color = "#0f766e" }: { points: RollupPoint[]; label: string; rtl: boolean; color?: string }) {
  const W = 140;
  const H = 36;
  if (points.length < 2) return null;
  const max = Math.max(1, ...points.map((p) => p.value));
  const step = W / (points.length - 1);
  const d = points
    .map((p, i) => {
      const px = rtl ? W - i * step : i * step;
      return `${i ? "L" : "M"}${px.toFixed(1)},${(H - 2 - (p.value / max) * (H - 4)).toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ direction: "ltr" }}>
      <path d={d} fill="none" stroke={color} strokeWidth={2} />
    </svg>
  );
}
