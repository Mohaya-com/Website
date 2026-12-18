# 0006. Framework content as versioned packs with a text status on every item

**Status:** accepted, Phase 1. Implements decision D3.

## Context

Regulatory text changes, comes in Arabic and English, and is licensed. Murshid must not present
invented text as SAMA's. Only some ITGF titles could be confirmed from public sources.

## Decision

- A framework is a YAML or JSON pack (`schema: murshid.framework/v1`), validated by a Zod schema
  that reports errors with line and column. Codes and versions are quoted strings, so `3.10`
  never becomes `3.1`.
- Every title, requirement and criterion has a `textStatus`: `official`, `working` or
  `pending`. The UI labels each one. Phase 1 ships ITGF with codes, confirmed English titles
  and four working Level 3 criteria; everything else is marked pending official text.
- Importing is idempotent. The same version updates in place, but removing structure needs a
  new version. A new version supersedes the old one, and mappings are re-pointed to it. Every
  import (and dry run from the admin page) is recorded with its diff.
- Global packs are loaded by the platform role (`pnpm framework:import`, the seed); a tenant can
  upload its own packs from Administration → Framework packs.

## Consequences

- Official text can be added later as a pack update without code changes, once the bank
  provides a licensed copy.
- Stub packs (CSF, BCM, NDMO, AI governance, anti-fraud) reserve codes so that mappings can be
  written before their content exists; unresolved mappings are listed as pending.
