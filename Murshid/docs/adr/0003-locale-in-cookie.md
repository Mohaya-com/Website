# 0003. Language from a cookie and the user's profile, not the URL

**Status:** accepted, Phase 1. Changes the plan, which put English under `/en`.

## Context

Murshid is an internal bank application behind sign-in, so search engines don't need language
URLs. Bank teams mix Arabic and English readers, and links get pasted into email and chat.

## Decision

The language is not part of the URL. next-intl reads the `NEXT_LOCALE` cookie and falls back to
Arabic. The language switcher sets the cookie and saves the choice on the user's profile, and
signing in applies the saved choice. `<html lang dir>` follows the locale.

## Consequences

- A shared link opens in each reader's own language.
- Routing, redirects and auth checks don't have to handle a locale segment.
- You can't link to a page in a specific language. Exported documents (Phase 5) carry their
  language explicitly instead.
