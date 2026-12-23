# Brand: QUPETra (كيوبترا)

The product is called QUPETra, written «كيوبترا» in the Arabic interface; Murshid is its code name
([ADR 0032](../adr/0032-qupetra-name-logo-and-navy-sidebar.md), which supersedes the Tiryaq brand of
[ADR 0029](../adr/0029-product-name-and-brand.md)). The files here:

- `qupetra-logo.png`: the logo as supplied, 1536 × 1024: the mark above the wordmark, on navy.
- `qupetra-app-icon-1024.png`: the app icon made from it (the mark on the logo's navy), 1024 × 1024.

## Colours

Measured from `qupetra-logo.png`.

| Name | Hex | Token | Use |
|---|---|---|---|
| Logo navy | `#01153D` | `brand-navy` | The logo's background; the classic sidebar and phone menu; icon backgrounds; the sign-in panels |
| Logo gold | `#F4B856` | `brand-gold` | The gold half of the ring, the dots, "QUPET"; icons and focus rings on logo navy (10:1) |
| Logo cream | `#FEF5EE` | `brand-cream` | The white half of the ring, "ra"; text on logo navy (16.6:1) |

Logo gold and cream are for the logo and for use on logo navy only; they fail contrast on white.
On light backgrounds the logo uses the light colourway (below). The rest of the interface keeps
its palette: `navy-900` `#0B1F4B` for text and buttons, and the darker golds for small text
(`gold-800` `#8A6114`, 5.5:1 on white; `gold-900` on the pale tints; `gold-500` on navy)
([ADR 0030](../adr/0030-two-themes.md)).

## The two looks

The interface has two looks, chosen per user from the user menu ([ADR 0030](../adr/0030-two-themes.md)):

| | Classic «كلاسيكي» (the default) | Motion «حركة» |
|---|---|---|
| Page | Paper `#F6F7F9`, white cards | White, `#F5F4EF` bands |
| Navigation | Sidebar in logo navy `#01153D`: cream links, gold icons, a white pill for the current page; the phone menu matches | Floating pill tab bar, navy for the current tab, «More» for the rest; a light phone menu |
| Figures and tables | Navy surface boxes; figures in gold `#E9B44C`, sky `#A9C1EE`, coral `#F2A08A`, white `#F4F1E8` | Light cards with navy figures |
| Headings | Amiri (Arabic), Cormorant Garamond (English) | Readex Pro (Arabic), Bricolage Grotesque (English), large |
| Numbers | Cormorant Garamond | Martian Mono |
| Body text | IBM Plex Sans Arabic / IBM Plex Sans | Readex Pro / Bricolage Grotesque |
| Sign-in | The stacked logo over a photo of Riyadh in logo navy, beside a navy card with white fields | The stacked logo on a logo-navy panel with a large headline and a moving strip, beside a white card |

Buttons, badges and fields are pills in both. The hero photo is from Pexels (free licence, no
attribution required); see `apps/web/public/images/CREDITS.md`.

## In the app

- `apps/web/components/shell/brand-art.ts`: the logo as vector paths, traced from
  `qupetra-logo.png`. Each colour was separated, traced with potrace at four times the size and
  brought back to the PNG's coordinates. Over the original the shapes overlap it by 99.5% (gold) and
  99.8% (white); the rest is anti-aliased edges.
- `apps/web/components/shell/brand-mark.tsx`: the mark alone, and the two colourways (`brandFills`):
  - `onDark`: cream and logo gold, exactly as supplied;
  - light: logo navy for the cream parts and `gold-700` `#B8822A` for the gold ones.
- `apps/web/components/shell/brand-lockup.tsx`:
  - `BrandLockup`: the mark beside the wordmark, at half the mark's height and centred on it, for
    bars and the sidebar, where the stacked artwork would be too small to read;
  - `BrandLockupStacked`: the artwork as supplied, mark above wordmark.
- `apps/web/components/shell/logo.tsx`: picks one of the three, with the product name in a visually
  hidden label beside the artwork:
  - the side-by-side lockup, 44 px high: the classic sidebar (`onDark`), the motion bar, the
    platform pages, and the sign-in pages below the lg breakpoint;
  - the mark alone (`compact`): headers on phones;
  - the stacked lockup (`stacked`): the sign-in panel.
- `apps/web/app/icon.svg`, `favicon.ico` (16, 32 and 48 px) and `apple-icon.png` (180 px): the mark
  on logo navy.

Ask for the master vector files (SVG or PDF) before printing the logo large, and replace
`brand-art.ts` with them when they arrive. Don't mirror the logo in RTL, reorder the stacked
artwork, recolour it outside the two colourways, or stretch it.
