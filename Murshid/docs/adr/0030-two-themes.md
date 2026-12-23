# 0030. Two looks, classic and motion, chosen per user; gold replaces teal

**Status:** accepted, after Phase 6. Replaces the "gold is for the artwork only" point of ADR 0029.
Amended by [ADR 0032](0032-qupetra-name-logo-and-navy-sidebar.md): the classic sidebar is now the
logo's navy instead of grey, and the product is now QUPETra.

## Context

Tiryaq asked for the interface to follow the two styles of its PO Tracker product, in the colours
of its own logo. PO Tracker offers two themes from a switcher: **Motion** (white, ink and one
accent colour, a floating tab bar, very large headings, monospaced numbers) and **Classic**
(paper, a grey sidebar, a photo hero, and figures and tables in dark slate boxes). The proposal
was approved with Classic as the default and the choice kept on the user's account.

Until now the interface used navy for text and buttons and teal as the accent. Gold, the logo's
second colour, was kept for the artwork because the logo's gold (#B8822A) fails the 4.5:1
contrast that small text needs.

## Decision

- **Two looks, one markup.** The root element carries `data-theme="classic"` or `"motion"`.
  `packages/ui/src/styles.css` defines the semantic colours, fonts, radii and shadows as
  Tailwind 4 theme variables and overrides them for motion, so a page needs no look-specific
  classes. Only three places have their own layout per look: the app shell
  (`components/shell/app-shell.tsx`: a sidebar in classic, a tab bar with «More» in motion), the
  dashboard (`components/dashboard/classic.tsx`, `motion.tsx`, over one `DashboardModel`) and the
  sign-in layout (`app/(auth)/layout.tsx`).
- **Surface boxes.** In classic, tables and figures sit in dark navy boxes. `.surface-box`
  redefines the semantic colours inside it (surface, foreground, muted text, borders, primary,
  accent, ring), so links, buttons, inputs and muted text turn light by themselves. Raw
  light-background text colours (`text-navy-900`, `text-gold-800`, `text-red-800` and others) are
  lifted inside a box unless the same element has its own background (a badge). These rules
  are unlayered so they win over Tailwind's utilities. In motion a surface box is an ordinary
  light surface. `Table` is always a surface box.
- **Gold replaces teal** as the accent in both looks, in shades that pass contrast: gold-800
  (#8A6114, 5.5:1 on white) for small text and under white text, gold-900 on gold-50/100 tints,
  gold-700 (#B8822A) for large text, focus rings and decoration only, and gold-500 (#E9B44C,
  8.5:1) on navy. Teal is gone from the palette.
- **Fonts**, self-hosted from `@fontsource` (OFL 1.1), so the CSP stays `font-src 'self'`:
  classic uses IBM Plex Sans Arabic for text, Amiri for headings and Cormorant Garamond for
  numbers and English headings; motion uses Readex Pro (Bricolage Grotesque in English) and
  Martian Mono for numbers.
- **The choice belongs to the user.** The user menu has a two-item switcher. It sets the
  `TIRYAQ_THEME` cookie and `auth.user.theme` (a nullable column with a check constraint), as the
  language does with `NEXT_LOCALE` and `auth.user.locale`: a new sign-in copies both from the
  account. With no choice, classic renders. The switcher changes the colours at once and then
  refreshes for the other layout.
- **Photo.** The classic hero and sign-in use a photo of Riyadh (Pexels licence, no attribution
  required; `apps/web/public/images/CREDITS.md`) under a navy overlay.

## Consequences

- Contrast is checked by axe in both looks: the phase specs run in classic, and
  `e2e/themes.spec.ts` runs about thirty pages in motion, the sign-in page, English, a phone
  width, and the switcher's round trip through the account.
- A component that paints its own light background inside a table must set a `bg-*` class on
  the same element as its text colour, or the box lifts the text to a light colour.
- New accent colour goes through `gold-*` and the semantic tokens; there is no teal to fall back
  to.
- The migration only adds a nullable column, so the previous release runs on the new schema.
