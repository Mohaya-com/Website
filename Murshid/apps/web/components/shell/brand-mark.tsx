/**
 * Tiryaq's mark: a half shield and a trail of dots. Rebuilt as vector paths from the supplied
 * artwork (docs/brand/), so it stays sharp at any size and takes the right colours on a light or a
 * dark background. Coordinates are those of the 1024 px app icon; don't mirror it in RTL.
 *
 * - `full`: twelve dots, from the 1024 px icon. For sizes of about 64 px and up.
 * - `simple`: six larger dots and a larger core, from the small icons on the brand board. Below
 *   64 px the full mark's smallest dots shrink under a pixel.
 */
type Dot = readonly [cx: number, cy: number, r: number];

const SHIELD_TOP_AND_SIDES = "M219 248.1A421.2 421.2 0 0 0 430 198.4";
const SHIELD_BOTTOM = "V748.3A336.7 336.7 0 0 1 219 435.6Z";

export const BRAND_MARK = {
  full: {
    viewBox: "217 196 619 645",
    shield: `${SHIELD_TOP_AND_SIDES}V328.4A125.7 125.7 0 0 0 430 576.4${SHIELD_BOTTOM}`,
    dots: [
      [451, 453, 62],
      [519.7, 234.6, 18.5],
      [594.2, 255.7, 21],
      [671.2, 262.6, 23.2],
      [671.2, 345.4, 25.5],
      [671.2, 428.2, 29],
      [663, 510.5, 32.2],
      [634.8, 588.2, 34.5],
      [586.5, 655.1, 35.2],
      [523.3, 708.4, 34.5],
      [689.6, 695.5, 43.5],
      [778.4, 783, 55],
    ] as Dot[],
  },
  simple: {
    viewBox: "217 196 595 579",
    shield: `${SHIELD_TOP_AND_SIDES}V314.9A137 137 0 0 0 430 583.1${SHIELD_BOTTOM}`,
    dots: [
      [458, 449, 77],
      [560, 251.3, 34.7],
      [657.4, 326.2, 39.3],
      [661.9, 448.6, 46],
      [621.4, 570.9, 54],
      [522.8, 669.4, 54],
      [733.3, 696.5, 76],
    ] as Dot[],
  },
} as const;

/** Tailwind fill classes for the two colourways: navy and gold on light, white and gold on navy. */
export function brandFills(onDark: boolean) {
  return onDark
    ? { ink: "fill-white", gold: "fill-gold-500" }
    : { ink: "fill-navy-900", gold: "fill-gold-700" };
}

export function BrandMark({
  variant = "simple",
  onDark = false,
  className,
}: {
  variant?: keyof typeof BRAND_MARK;
  onDark?: boolean;
  className?: string;
}) {
  const v = BRAND_MARK[variant];
  const fills = brandFills(onDark);
  return (
    <svg aria-hidden="true" focusable="false" viewBox={v.viewBox} className={className}>
      <path d={v.shield} className={fills.ink} />
      <g className={fills.gold}>
        {v.dots.map(([cx, cy, r]) => (
          <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} />
        ))}
      </g>
    </svg>
  );
}
