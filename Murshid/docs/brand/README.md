# Brand: QuPetra (كيوبترا)

The product is called QuPetra, written «كيوبترا» in the Arabic interface; Murshid is its code name. Its
design is the company website's, qupetra.com ([ADR 0033](../adr/0033-the-website-design.md)). The files here:

- `qupetra-logo.png`: the logo as first supplied, 1536 × 1024: the mark above the wordmark, on navy.
- `qupetra-app-icon-1024.png`: an app icon made from it, 1024 × 1024.

The app draws the website's vectors, not these images.

## Colours

| Name | Hex | Token | Use |
|---|---|---|---|
| Ink | `#00143C` | `navy-900`, `brand-navy` | Text, buttons, dark fields, the sidebar, icon background |
| Bar | `#000C28` | `bar` | The floating bar |
| Lighter navy | `#0B2457`, `#1B418D` | `navy-800`, `navy-700` | Table heads on navy; hover |
| Cream | `#FEF5EE` | `background`, `brand-cream` | The page; text on navy |
| Gold | `#F4B857` | `gold-500`, `brand-gold` | Main actions, the current page, marks on navy (10:1) |
| Gold on cream | `#DB9A2F` | `gold-600` | Shapes on light backgrounds, never text |
| Gold for large text | `#B5761A` | `gold-700` | Large text and focus rings on cream (3.5:1) |
| Gold for text | `#865608` | `gold-800` | Small text on cream (5.8:1); `gold-900` on `gold-50` and `gold-100` |
| Quiet text | `#3D4B6C`, `#BECAE0` | `muted-foreground` | On cream, on navy |

## Type

Alexandria, weight 500 (600 on gold buttons), for headings, navigation, buttons and numbers. IBM Plex
Sans Arabic for everything read as text, in both languages. Both are open fonts (OFL) served by the app.

## The two looks

Same colours and fonts; the layout differs, chosen per user ([ADR 0030](../adr/0030-two-themes.md)):

| | Classic «كلاسيكي» (the default) | Motion «حركة» |
|---|---|---|
| Navigation | Navy sidebar, a gold pill for the current page | The website's floating navy bar, gold for the current page, «More» for the rest |
| Figures and tables | Navy boxes | Light surfaces |
| Dashboard | The mark as a gauge on a navy field | A large greeting and numbered sections |
| Sign-in | The Siq opening on the Treasury | The mark with the Treasury in it |

Buttons and badges are pills; fields have a 10 px radius. No photographs.

## In the app

- `components/shell/brand-art.ts`: the mark, both wordmarks and the Treasury, as paths.
- `components/shell/brand-mark.tsx`: the mark, and the mark beside the wordmark in the page's language.
- `components/shell/logo.tsx`: picks one, with the product's name for screen readers.
- `components/shell/brand-scenes.tsx`: the pictures and the gauge; the SVG files are in `public/images`.
- `app/icon.svg`, `favicon.ico`, `apple-icon.png`: the website's icons.

Don't mirror the logo in RTL, recolour it outside the two colourways, or stretch it.
