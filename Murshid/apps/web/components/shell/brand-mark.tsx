import { BRAND_ART } from "./brand-art";

/**
 * Tailwind fill classes for the two colourways: on navy, exactly the supplied artwork (cream and
 * the logo's gold); on light backgrounds, the cream turns to the logo's navy and the gold darkens to
 * gold-700, because the light gold is too faint on white.
 */
export function brandFills(onDark: boolean) {
  return onDark ? { ink: "fill-brand-cream", gold: "fill-brand-gold" } : { ink: "fill-brand-navy", gold: "fill-gold-700" };
}

/** The viewBox of the mark alone, with a little room for anti-aliasing. */
const { box } = BRAND_ART.mark;
export const MARK_VIEWBOX = `${box.x - 4} ${box.y - 4} ${box.width + 8} ${box.height + 8}`;

/** QUPETra's mark: the broken ring and its trail of dots. Don't mirror it in RTL. */
export function BrandMark({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  const fills = brandFills(onDark);
  return (
    <svg aria-hidden="true" focusable="false" viewBox={MARK_VIEWBOX} className={className}>
      <path d={BRAND_ART.mark.ink} className={fills.ink} />
      <path d={BRAND_ART.mark.gold} className={fills.gold} />
    </svg>
  );
}
