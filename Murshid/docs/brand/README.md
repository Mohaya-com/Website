# Brand: Tiryaq (ترياق)

The product is called Tiryaq (ترياق) after the company; Murshid is its code name
([ADR 0029](../adr/0029-product-name-and-brand.md)). The two files here are the originals Tiryaq
supplied:

- `tiryaq-brand-board.png`: the lockups (Arabic wordmark with the tagline "Quantum-safe security &
  GRC") on light, navy and charcoal backgrounds, and the app icon at decreasing sizes, including a
  simplified mark with fewer, larger dots for small sizes.
- `tiryaq-app-icon-1024.png`: the app icon, 1024 × 1024.

## Colours

Measured from the files above.

| Name | Hex | Use |
|---|---|---|
| Navy | `#0B1F4B` | Shield on light backgrounds; icon background; `navy-900` and `primary` in `packages/ui/src/styles.css` |
| Gold on navy | `#E9B44C` | Dots on navy (`gold-500`) |
| Gold on light | `#B8822A` | Dots on light backgrounds (`gold-700`) |
| Light background | `#F6F7F9` | Background of the light lockup |
| Charcoal | `#3A3F4B` | Background of the one-colour (white) lockup |

The logo's gold (`#B8822A`) doesn't meet the 4.5:1 contrast ratio that small text needs on white.
The interface uses it for the mark, large text, focus rings and decoration, and uses darker golds
for small text: `gold-800` `#8A6114` (5.5:1 on white, also under white text) and `gold-900`
`#6B4A0F` on the pale `gold-50`/`gold-100` tints. On navy, `gold-500` `#E9B44C` (8.5:1) works for
text too. Gold replaced teal as the accent in both looks ([ADR 0030](../adr/0030-two-themes.md)).

## The two looks

The interface has two looks, chosen per user from the user menu ([ADR 0030](../adr/0030-two-themes.md)):

| | Classic «كلاسيكي» (the default) | Motion «حركة» |
|---|---|---|
| Page | Paper `#F6F7F9`, white cards | White, `#F5F4EF` bands |
| Navigation | Grey sidebar (`#E9ECF2` → `#CDD4E0`), white pill for the current page, gold icon | Floating pill tab bar, navy for the current tab, «More» for the rest |
| Figures and tables | Navy surface boxes; figures in gold `#E9B44C`, sky `#A9C1EE`, coral `#F2A08A`, white `#F4F1E8` | Light cards with navy figures |
| Headings | Amiri (Arabic), Cormorant Garamond (English) | Readex Pro (Arabic), Bricolage Grotesque (English), large |
| Numbers | Cormorant Garamond | Martian Mono |
| Body text | IBM Plex Sans Arabic / IBM Plex Sans | Readex Pro / Bricolage Grotesque |
| Sign-in | Photo of Riyadh beside a navy card with white fields | Navy panel with a large headline and a moving strip, beside a white card |

Buttons, badges and fields are pills in both. The hero photo is from Pexels (free licence, no
attribution required); see `apps/web/public/images/CREDITS.md`.

## In the app

- `apps/web/components/shell/brand-mark.tsx`: the mark as vector paths, in two variants.
  - `full`, rebuilt from the 1024 px icon: the shield is three circular arcs and two straight
    edges, and the notch is concentric with the large dot. Rendered at 1024 px, it overlaps the
    original by 99% (shield) and 98% (dots); the remaining pixels are anti-aliased edges. Use it
    at 64 px and above.
  - `simple` (the default), the brand board's small-size mark with six larger dots. Below 64 px
    the full mark's smallest dots shrink under a pixel and fade.

  `onDark` switches between the light and dark colourways.
- `apps/web/components/shell/brand-lockup.tsx`: the lockup, as on the board's top row: the
  wordmark «ترياق» and the full mark to its right. The letters are traced from the board (99%
  overlap with the original at its size); the six dots are exact circles, all one size. The mark
  is the same rebuilt mark, placed with the board's scale and offset (under 0.1 px off). The
  tagline is left out: at app sizes it would be a few pixels high.
- `apps/web/components/shell/logo.tsx`: the lockup, 44 px high, in the sidebar (`onDark`), the
  sign-in pages and the platform pages; the mark alone when `compact`. The product name is a
  visually hidden label beside the artwork.
- `apps/web/app/icon.svg` and `apps/web/app/favicon.ico`: the browser tab icon, from the
  simplified mark on the brand board (six dots), which stays legible at 16 px.
- `apps/web/app/apple-icon.png`: 180 px, downscaled from the 1024 px icon.

The wordmark «ترياق» is custom lettering, and the traced version is close but not the master
artwork: corners are very slightly rounded. Ask Tiryaq for the vector files (SVG or PDF) before
printing the lockup large, and replace the traced letters and the rebuilt mark with the official
vectors when they arrive.

Don't mirror the mark or the lockup in either direction, reorder the lockup's parts, recolour
them outside the colourways above, or stretch them.
