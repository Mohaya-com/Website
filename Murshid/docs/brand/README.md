# Brand: Tiryaq (ترياق)

Murshid is a Tiryaq product. The two files here are the originals Tiryaq supplied:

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

The gold is for the mark only. It doesn't meet the 4.5:1 contrast ratio that text needs on white,
so buttons and links keep the existing navy and teal.

## In the app

- `apps/web/components/shell/brand-mark.tsx`: the mark as vector paths, in two variants.
  - `full`, rebuilt from the 1024 px icon: the shield is three circular arcs and two straight
    edges, and the notch is concentric with the large dot. Rendered at 1024 px, it overlaps the
    original by 99% (shield) and 98% (dots); the remaining pixels are anti-aliased edges. Use it
    at 64 px and above.
  - `simple` (the default), the brand board's small-size mark with six larger dots. Below 64 px
    the full mark's smallest dots shrink under a pixel and fade.

  `onDark` switches between the light and dark colourways.
- `apps/web/components/shell/logo.tsx`: the simple mark (36 px high) next to the product name, in
  the sidebar (`onDark`), the sign-in pages and the platform pages.
- `apps/web/app/icon.svg` and `apps/web/app/favicon.ico`: the browser tab icon, from the
  simplified mark on the brand board (six dots), which stays legible at 16 px.
- `apps/web/app/apple-icon.png`: 180 px, downscaled from the 1024 px icon.

The Arabic wordmark «ترياق» is custom lettering and is not rebuilt here. Ask Tiryaq for the vector
files (SVG or PDF) before using the full lockup anywhere, and replace the rebuilt mark with the
official vector when it arrives.

Don't mirror the mark in right-to-left layouts, recolour it outside the colourways above, or
stretch it.
