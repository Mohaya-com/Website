# 0033. The product wears the company website's design

- **Status:** Accepted (after Phase 6). Amends [0030](0030-two-themes.md) (fonts, colours, photo) and
  [0032](0032-qupetra-name-logo-and-navy-sidebar.md) (spelling, logo source).

## Context

QuPetra has a public website, qupetra.com, with its own design. The product had grown a separate
one: cool grey pages, two navies, serif headings in one look and grotesque ones in the other, a photo
of Riyadh. The owner asked for the system to match the website.

## Decision

- **One design, two layouts.** Classic and motion stay, per user, but differ only in layout: classic
  has the navy sidebar and navy boxes for tables and figures; motion has the website's floating navy
  bar, light surfaces and larger headings.
- **Tokens from the website's `site.css`:** ink `#00143C`, bar `#000C28`, cream `#FEF5EE`, gold
  `#F4B857` (`#DB9A2F` for shapes on cream, `#865608` for small text on cream), quiet text `#3D4B6C`
  and `#BECAE0`. The scale names (`navy-*`, `gold-*`) stay, so pages did not change.
- **Two faces:** Alexandria (500, 600 on gold buttons) for headings, navigation, buttons and numbers;
  IBM Plex Sans Arabic for all other text, in both languages. The other font packages are gone.
- **The website's own logo vectors** replace the ones traced from the PNG, with the Arabic wordmark on
  Arabic pages and the Latin one on English pages.
- **"QuPetra"** is the English spelling, as on the website and in its wordmark, not "QUPETra".
- **Its pictures replace the photo:** the Siq and the Treasury (classic sign-in), the mark with the
  Treasury in it (motion sign-in), the banknote engraving, and the mark drawn as a gauge on the
  classic dashboard. They are SVG, drawn from the website's scripts.
- **The maturity scale** runs from red through amber to navy: level 3 (the usual target) and above are
  navy tints, so "at target" reads at a glance. Overdue stays red and done stays green.

## Consequences

- Contrast is still checked with axe in both looks; gold-600 must never carry text.
- PDFs keep the Noto faces installed in the image; their colours follow the design.
- If the website's design changes, change `packages/ui/src/styles.css` and `brand-art.ts`.
- Prompts that name the product changed spelling, so their versions went up by one.
