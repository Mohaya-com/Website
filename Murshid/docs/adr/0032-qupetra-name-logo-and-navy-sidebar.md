# 0032. The product is called QUPETra (كيوبترا), with its supplied logo; the classic sidebar takes the logo's navy

**Status:** accepted, after Phase 6. Supersedes [ADR 0029](0029-product-name-and-brand.md) and
amends [ADR 0030](0030-two-themes.md) (the classic sidebar).

## Context

The owner supplied a new logo: a ring broken at the top, white on the left and gold on the right,
with a trail of gold dots from its centre, over the wordmark "QUPETra" ("QUPET" in gold, "ra" in
white), on navy. They asked for it to be adopted, for the product to be renamed QUPETra, written
«كيوبترا» in the Arabic interface, and for the sidebar to take the navy of the logo's background.
Only a 1536 × 1024 PNG was supplied.

## Decision

- **Users see QUPETra.** Every place ADR 0029 listed now says «كيوبترا» in Arabic and "QUPETra" in
  English: the messages, emails and weekly digest, the SAMA and board reports, generated documents
  and evidence packages, calendar events, Teams messages, the TOTP issuer and Better Auth's app
  name, the default sender (`MAIL_FROM`) and the demo knowledge notes. The logo itself stays in
  Latin letters in both languages.
- **Internal names stay.** Murshid remains the code name (folder, packages, databases, chart). The
  cookies keep their names, `TIRYAQ_THEME` and `TIRYAQ_SETUP_LATER`: nobody sees them, and
  renaming them would reset every user's look and "continue later" choice for nothing.
- **The logo is the supplied artwork, traced to vectors** (`components/shell/brand-art.ts`). Each
  colour was separated from the PNG, traced with potrace at four times the size and brought back
  to the PNG's pixel coordinates. Rendered over the original, the shapes overlap it by 99.5%
  (gold) and 99.8% (white). There are three arrangements:
  - the mark alone;
  - the mark beside the wordmark, for bars and the sidebar, where the stacked artwork would be too
    small to read at 44 px;
  - the supplied stacked artwork, on the sign-in panel.
- **Two colourways.** On navy, exactly the supplied colours: cream `#FEF5EE` and gold `#F4B856`.
  On white, the cream becomes the logo's navy and the gold darkens to `gold-700`, because the
  light gold is barely visible on white.
- **The classic sidebar and phone menu take the logo's navy** (`brand-navy`, `#01153D`, measured
  from the PNG):
  - links are cream, with gold icons;
  - section headings are `navy-300` (8:1);
  - the current page is a white pill with a gold icon, as before;
  - focus rings turn gold inside `.nav-dark`.

  The rest of the palette is unchanged. Motion has no sidebar; its phone menu stays light.
- **The tab and app icons** are the mark on the logo's navy (`app/icon.svg`, `favicon.ico`,
  `apple-icon.png`).
- **Prompts that name the product were re-versioned**, as for any prompt change (ADR 0008).

## Consequences

- An authenticator that already holds a demo or tenant TOTP secret keeps its old "Tiryaq" label
  until it is enrolled again; the codes don't change.
- Fixing the phone menu while making it navy showed that it had never opened properly. Both
  headers blurred the content behind them with `backdrop-filter`, and that made the header the
  containing block of the fixed menu panel, which shrank to a strip inside the header. Headers now
  blur from md up, where there is no phone menu, and the panel starts at the header's bottom edge.
  `e2e/themes.spec.ts` checks the panel's height and clicks a link low in the menu.
- The traced wordmark is close but not the master artwork. Replace `brand-art.ts` with official
  vector files when they exist.
