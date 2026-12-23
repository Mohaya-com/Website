import { cn } from "@murshid/ui";
import { MARK, WORDMARKS } from "./brand-art";

/**
 * The two colourways, as on the website: cream and gold on navy; on light backgrounds the cream turns
 * navy and the gold darkens to gold-600.
 */
function brandFills(onDark: boolean) {
  return onDark ? { ink: "fill-brand-cream", gold: "fill-brand-gold" } : { ink: "fill-brand-navy", gold: "fill-gold-600" };
}

/** QuPetra's mark: the broken ring and its trail of dots. Don't mirror it in RTL. */
export function BrandMark({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  const fills = brandFills(onDark);
  return (
    <svg aria-hidden="true" focusable="false" viewBox={MARK.viewBox} className={className}>
      <path d={MARK.ink} className={fills.ink} />
      <path d={MARK.gold} className={fills.gold} />
      {MARK.dots.map(([c, r]) => (
        <circle key={c} cx={c} cy={c} r={r} className={fills.gold} />
      ))}
    </svg>
  );
}

/** The mark and the wordmark side by side, in the page's language. `large` for the sign-in panel. */
export function BrandLockup({ locale, onDark = false, large = false }: { locale: "ar" | "en"; onDark?: boolean; large?: boolean }) {
  const fills = brandFills(onDark);
  const word = WORDMARKS[locale];
  const height = locale === "ar" ? (large ? "h-12" : "h-[29px]") : large ? "h-9" : "h-[21px]";
  return (
    <span className={cn("inline-flex shrink-0 items-center", large ? "gap-4" : "gap-2.5")}>
      <BrandMark onDark={onDark} className={large ? "size-15" : "size-9"} />
      <svg aria-hidden="true" focusable="false" viewBox={word.viewBox} className={cn("w-auto", height)}>
        <path d={word.ink} className={fills.ink} />
        <path d={word.gold} className={fills.gold} />
      </svg>
    </span>
  );
}
