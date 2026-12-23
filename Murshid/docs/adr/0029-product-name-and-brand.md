# 0029. The product is called Tiryaq (ترياق); Murshid stays the code name

**Status:** superseded by [ADR 0032](0032-qupetra-name-logo-and-navy-sidebar.md): the product is now
QUPETra (كيوبترا), with a new logo. Kept as the record of the first rebrand.

## Context

The product was built as "Murshid" (مُرشِد) with a neutral text logo (PLAN, question 8). Tiryaq
supplied its brand (a half-shield mark with a trail of dots, the wordmark «ترياق», navy and
gold) and chose to sell the product under the company's own name.

The name appears in two kinds of places:

- what people see: the interface, emails, reports, documents, calendar events, Teams messages,
  the authenticator app's label, and the text the AI is told to follow;
- what operators and developers see: the folder, the `@murshid/*` packages, the databases and
  roles (`murshid_app`, `murshid_platform`), the Helm chart, metric and header names, and the
  documentation.

Renaming the second kind would break existing installations (database and role names, Helm
release values, secrets) and gain nothing for users.

## Decision

- **Users see Tiryaq.** Every message in `apps/web/messages`, the emails and weekly digest, the
  SAMA and board reports, generated documents and evidence packages, calendar events, Teams
  messages, the TOTP issuer and Better Auth's app name, the default sender
  (`MAIL_FROM`), and the demo knowledge notes say «ترياق» / "Tiryaq".
- **Murshid stays the code name** for everything in the second list. `docs/` keeps calling the
  codebase Murshid.
- **The logo is Tiryaq's lockup**, drawn as SVG (`components/shell/brand-lockup.tsx`,
  `brand-mark.tsx`): the mark rebuilt from the 1024 px icon, and the wordmark traced from the
  brand board, because no vector file was supplied. Both colourways come from the board: navy
  and gold on light, white and gold on navy. The page reads the product name from a visually
  hidden label, not from the artwork. Details in `docs/brand/README.md`.
- **Gold is for the artwork only.** It fails the 4.5:1 contrast that text needs, so text,
  buttons and links stay navy and teal. (Replaced by ADR 0030: darker golds now replace teal.)
- **Prompts that name the product were re-versioned**, as for any prompt change (ADR 0008).

## Consequences

- An existing `.env` keeps its own `MAIL_FROM` until someone edits it.
- Authenticator apps that were set up earlier keep the old label; codes still work, because
  the label isn't part of the secret.
- The evidence coach keeps its Arabic name «مرشد الأدلة»: it is a feature, not the product.
- When Tiryaq supplies the official vector wordmark, it replaces the traced paths; nothing else
  changes.
