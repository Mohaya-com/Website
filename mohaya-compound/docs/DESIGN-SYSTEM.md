# Design System — "Contemporary Sanctuary"

Derived from the approved reference `Mohaya-Compound.html`. Tokens live in `src/index.css`
(`@theme`) and are used through Tailwind utilities (`bg-primary`, `text-muted`, `rounded-lg` …).
A living preview is at `/design-system` (screenshots in the project files under `designs/phase1/`).

## Principles
Minimal, calm, luxurious, secure. Generous whitespace, one strong headline per screen, flat surfaces
with hairline borders instead of shadows, sand/desert illustration used once per screen at most.
No gradients, no decorative dashboards, no animation that isn't feedback.

## Colour
| Token | Hex | Use |
|---|---|---|
| `primary` / `ink` | #183C34 | Primary buttons, headings, body text |
| `primary-hover` | #285249 | Hover of primary |
| `secondary` / `success` | #16876B | Confirmations, success states |
| `sand` | #E6D3AC | Illustration, logo stroke, highlights |
| `paper` | #F7F3EA | App background |
| `ivory` | #FFFDF8 | Cards, dialogs |
| `gold` | #BFA36D | Accent lines, eyebrows |
| `forest` | #102F29 | CTA panels, dark surfaces |
| `olive` | #556E49 | Third line of the hero headline |
| `muted` | #53645B | Secondary text (AA on paper: 5.9:1) |
| `line` | #D9D9CA | Hairline borders |
| `sage` / `mist` | #E9EEE4 / #E9EBE2 | Icon boxes, tinted sections |
| `warning` / `warning-soft` | #B9842F / #F2E7CF | Approaching thresholds, alerts |
| `error` / `error-soft` | #C44740 / #F6DEDB | Overdue, errors, destructive actions |
| `focus` | #986217 | 3px focus ring, offset 3px |

Visit timer colours: green (`success`) within normal duration, amber (`warning`) approaching,
red (`error`) overdue. Colour is always paired with a text label.

## Typography
Noto Sans Arabic (self-hosted via @fontsource, Arabic + Latin subsets) — 400, 500, 700, 800.
Body 16px / 1.75. Hero `clamp(40px, 6vw, 85px)` weight 800. Section titles `clamp(26px, 4vw, 44px)`.
Numbers use tabular figures (`.num`). Times, villa numbers and codes use Latin digits in both languages;
inputs accept Arabic-Indic digits and normalise them (`src/lib/digits.ts`).

## Shape and spacing
Radius: 8px (controls), 10px (tiles), 15px (cards), 20px (hero art, dialogs).
Container: `min(1240px, 100% - 40px)` (80px gutters from 720px, 28px under 400px).
Controls: min-height 48px (inputs), 50px (buttons), 58px (hero CTA), 72px (guard action buttons).
All interactive targets ≥ 44×44px.

## Components (src/components)
- `ui/button` — variants `primary | secondary | light | quiet | danger | link`, sizes `sm | md | lg | xl | icon`, `loading`, `block`.
- `ui/input`, `ui/field` — label, hint, error wired with `aria-describedby`; errors use `role="alert"`.
- `ui/card`, `StatTile` — ivory surface, hairline border; stat tiles for counts.
- `ui/badge` — status pill with dot (success / warning / error / info / neutral).
- `ui/alert` — tinted panel with title, body, actions (used for delivery notifications).
- `brand/logo` — logo mark + bilingual wordmark. `brand/desert-art` — SVG desert/villa/palm illustration.
- `language-switch`, `offline-banner`, `page-loader`.

## Responsive patterns
| Range | Pattern |
|---|---|
| 320–639 | Bottom navigation, single column, full-width primary buttons, full-screen scanner, sheet-style dialogs |
| 640–1023 | Adaptive sidebar (icons, expands in landscape), two-column and master-detail layouts |
| 1024+ | Collapsible side navigation + top bar, multi-column dashboards, data tables with filters |

## Direction
Arabic is RTL by default; `<html dir>` flips on language change. Use logical utilities
(`ms-*`, `pe-*`, `start-*`, `text-start`). Directional icons (arrows, chevrons) flip with
`rtl:` / `ltr:` variants; non-directional icons (check, clock) never flip.

## Motion
Only 150–250ms transitions on hover/press and a single 450ms reveal. All disabled under
`prefers-reduced-motion`.
