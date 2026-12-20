/** Scale of maturity levels 0–5 drawn along the inline axis (right to left in Arabic). */
const MAX = 5;
const at = (x: number) => `${Math.min(100, Math.max(0, (x / MAX) * 100))}%`;

/**
 * Peers' middle half (25th to 75th percentile) as a band, their median as a line, and this bank's
 * level as a dot. Decorative: the numbers are in the neighbouring cells.
 */
export function RangeBar({ level, p25, median, p75 }: { level: number | null; p25: number; median: number; p75: number }) {
  return (
    <div className="relative h-5 w-40 min-w-40" aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-muted" />
      <div
        className="absolute top-1/2 h-3 -translate-y-1/2 rounded-sm bg-teal-200"
        style={{ insetInlineStart: at(p25), width: `calc(${at(p75)} - ${at(p25)})` }}
      />
      <div className="absolute top-0 h-5 w-0.5 bg-teal-800" style={{ insetInlineStart: at(median) }} />
      {level != null ? (
        <div
          className="absolute top-1/2 size-3 -translate-y-1/2 rounded-full border-2 border-surface bg-navy-900 rtl:translate-x-1/2 ltr:-translate-x-1/2"
          style={{ insetInlineStart: at(level) }}
        />
      ) : null}
    </div>
  );
}
