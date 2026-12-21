# 0026. Peer benchmarking is opt-in, give-to-get, and computed in the database as aggregates of at least five banks

**Status:** accepted, Phase 6.

## Context

PLAN 6.1 lets a bank compare its ITGF maturity with other banks on the same installation. The
comparison is valuable only if banks trust that no other bank can see their own levels, and
that the platform operator can't either. Row-level security keeps each tenant in its own rows,
so a cross-tenant view needs a deliberate, narrow exception.

## Decision

- **Opt-in, by the Tenant Admin.** A bank takes part only after its Tenant Admin opts in
  (`benchmark:manage`). Leaving takes effect at once. A bank may declare a size band (large,
  medium, small) to compare with banks of its size. The band is never shown to anyone else.
- **Give to get.** A bank that doesn't take part sees only its own levels, never the cohort.
- **Computed in the database.** `app.benchmark_cohort` is a `SECURITY DEFINER` function, the
  only path across tenants. It returns the 25th, 50th and 75th percentiles of each domain's and
  the framework's latest level, rounded to one decimal, and nothing else: no tenant ids, names or
  individual levels.
- **k ≥ 5.** An aggregate is returned only where at least five other participating banks have a
  level (`BENCHMARK_MIN_PEERS`). The page says "fewer than 5 banks" instead of a number. The
  minimum is in the SQL, so a bug in the application can't lower it.
- **Current banks only.** A participant counts only with a framework level from the last 180
  days, and simulations never count.
- **The platform operator** sees the same aggregates across all participants, under the same
  minimum, and the number of participants: never a bank's name next to a level.
- **Wording.** The page shows a quartile band ("lower middle") rather than a rank, and says the
  comparison is self-assessed maturity, not an audit result.

## Consequences

- Small installations show nothing for a while: with fewer than five other banks, every row
  reads "fewer than 5 banks". The page shows how many banks take part, so a bank knows how far it
  is from a comparison.
- Five is a floor, not a guarantee. With exactly five peers, a bank that knows four of them could
  narrow down the fifth. Raising `v_min` in the function, and the constant with it, is a
  one-line migration if a regulator or the banks ask for more.
- Size bands are self-declared. A bank that declares the wrong band only skews its own view.
