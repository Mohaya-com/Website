# 0020. Service errors stay in English in code; an Arabic catalogue is attached at the edge and checked by a test

**Status:** accepted, Phase 4.

## Context

Services throw `ValidationError`, `ConflictError` and `NotFoundError` with English messages,
which suit logs, API clients and tests. Forms showed these messages as they were, so an Arabic
user could read "Answer every risk question" in the middle of an Arabic page. About 200 messages
exist across the modules, and more come with every phase.

## Decision

- `packages/core/src/errors/arabic.ts` holds the Arabic for every message:
  - exact entries keyed by the English;
  - patterns for messages built from values (state transitions, counts);
  - record names for "… not found".
- `toErrorResponse` attaches `localized: { ar, en }` when an error has no localized text of its
  own. Server actions and API routes both use it, so the Arabic interface shows the Arabic.
- Zod's own issue messages have no translation. The Arabic interface shows the generic "راجع القيم
  المدخلة." in their place; the browser's own checks (required, lengths) catch most of these first.
- `errors/arabic.test.ts` scans `packages/core/src` and `apps/web/lib` for every literal message
  passed to these errors. It fails when one has no Arabic, so a new message can't ship English-only.

## Consequences

- Services stay readable and their tests keep matching English messages.
- A message built at runtime from a variable can't be checked by the scan. Such messages should go
  through a pattern entry, or pass `localized` themselves.
