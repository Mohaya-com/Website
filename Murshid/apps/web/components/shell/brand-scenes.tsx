import { cn } from "@murshid/ui";
import { MARK, TREASURY } from "./brand-art";

/**
 * The website's pictures, drawn on navy. All are decoration, hidden from assistive technology, and
 * never mirrored in RTL.
 */

/** The Siq opening on the Treasury: fills its box, fading into the navy on the side of the words. */
export function SiqScene({ className }: { className?: string }) {
  return <div aria-hidden className={cn("bg-[url('/images/siq.svg')] bg-cover bg-center", className)} />;
}

/** The mark with the Treasury standing in it, over the banknote engraving. */
export function TreasuryMark({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("relative aspect-square", className)}>
      <div className="absolute -inset-[60%] bg-[url('/images/guilloche-dark.svg')] bg-contain bg-center bg-no-repeat" />
      <svg focusable="false" viewBox={MARK.viewBox} className="relative size-full">
        <path d={MARK.ink} className="fill-brand-cream" />
        <path d={MARK.gold} className="fill-brand-gold" />
        {MARK.dots.slice(0, 3).map(([c, r]) => (
          <circle key={c} cx={c} cy={c} r={r} className="fill-brand-gold" />
        ))}
        <path d={TREASURY} fillRule="evenodd" transform="translate(0 101) scale(61 -61)" className="fill-brand-cream" />
      </svg>
    </div>
  );
}

/** The mark as a gauge: gold runs round the ring from its opening at the top, up to `value` (0–1). */
export function MarkGauge({ value, label, className }: { value: number | null; label: string; className?: string }) {
  const r = 195.5;
  const c = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value ?? 0));
  return (
    <svg aria-hidden="true" focusable="false" viewBox={MARK.viewBox} className={className} style={{ direction: "ltr" }}>
      <clipPath id="mark-ring">
        <path d={MARK.ink + MARK.gold} />
      </clipPath>
      <g clipPath="url(#mark-ring)" fill="none" strokeWidth={122}>
        <circle r={r} className="stroke-brand-cream/20" />
        <circle r={r} className="stroke-brand-gold" strokeDasharray={`${(c * share).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90)" />
      </g>
      {MARK.dots.slice(0, 3).map(([at, radius]) => (
        <circle key={at} cx={at} cy={at} r={radius} className="fill-brand-gold" />
      ))}
      <text dominantBaseline="central" textAnchor="middle" className="fill-brand-cream font-num text-[74px] font-medium">
        {label}
      </text>
    </svg>
  );
}
