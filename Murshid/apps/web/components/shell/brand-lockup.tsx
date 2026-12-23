import { BRAND_ART } from "./brand-art";
import { brandFills } from "./brand-mark";

const { mark, wordmark } = BRAND_ART;

/**
 * The horizontal lockup, for bars and the sidebar: the mark, then the wordmark at half the mark's
 * height, centred on it. The supplied artwork stacks them (`BrandLockupStacked`); side by side
 * keeps the logo legible in a 44 px bar. The wordmark reads left to right in both languages.
 */
const WORD_SCALE = mark.box.height / 2 / wordmark.box.height;
const GAP = 120;
const WORD_X = mark.box.x + mark.box.width + GAP;
const WORD_TRANSFORM = `translate(${(WORD_X - wordmark.box.x * WORD_SCALE).toFixed(2)} ${(
  mark.box.y +
  mark.box.height / 2 -
  (wordmark.box.y + wordmark.box.height / 2) * WORD_SCALE
).toFixed(2)}) scale(${WORD_SCALE.toFixed(4)})`;
const HORIZONTAL_VIEWBOX = `${mark.box.x - 4} ${mark.box.y - 4} ${Math.ceil(
  WORD_X + wordmark.box.width * WORD_SCALE - mark.box.x + 8,
)} ${mark.box.height + 8}`;

export function BrandLockup({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  const fills = brandFills(onDark);
  return (
    <svg aria-hidden="true" focusable="false" viewBox={HORIZONTAL_VIEWBOX} className={className}>
      <path d={mark.ink} className={fills.ink} />
      <path d={mark.gold} className={fills.gold} />
      <g transform={WORD_TRANSFORM}>
        <path d={wordmark.ink} className={fills.ink} />
        <path d={wordmark.gold} className={fills.gold} />
      </g>
    </svg>
  );
}

/** The supplied artwork as it is: the mark above the wordmark. */
export function BrandLockupStacked({ onDark = false, className }: { onDark?: boolean; className?: string }) {
  const fills = brandFills(onDark);
  const x = wordmark.box.x - 4;
  const y = mark.box.y - 4;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`${x} ${y} ${wordmark.box.width + 8} ${wordmark.box.y + wordmark.box.height + 4 - y}`}
      className={className}
    >
      <path d={mark.ink} className={fills.ink} />
      <path d={mark.gold} className={fills.gold} />
      <path d={wordmark.ink} className={fills.ink} />
      <path d={wordmark.gold} className={fills.gold} />
    </svg>
  );
}
