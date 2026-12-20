# 0021. Dashboards read daily rollups and maturity snapshots; past days are never recomputed

**Status:** accepted, Phase 5.

## Context

The board dashboard (PLAN 5.1) shows maturity by framework, domain, department and person,
planned against actual maturity over time, task delivery with trends, and service management.
Counting tasks and evidence from the raw tables on every page view is fine for today's figures.
It can't give a trend, though: what was open and overdue on a past day can't be rebuilt from
current state once tasks have moved on. Phase 6 targets a p95 under 2 seconds at 50,000 tasks.

## Decision

- **Daily rollups.** `app.daily_rollup` holds one value per tenant, day, metric and dimension:
  - `tasks.open` and `tasks.overdue` by tenant, framework, department and person;
  - `tasks.done` (completed that day), `evidence.awaiting`, `incidents.open` and
    `sla.breached_open` by tenant.

  The worker rebuilds today's rows every 15 minutes and once more at 23:58. A rebuild replaces
  the day's rows, so it is idempotent, and the last rebuild of a day is what that day keeps. The
  table is tenant-scoped with RLS. It isn't audited, because every value is derived and rebuilt.
- **Today.** Today's figures come from today's rollup rows, at most 15 minutes old. When the worker
  hasn't written them yet, the dashboard counts them live and appends them to the trend, so a new
  tenant sees figures at once. Maturity is always read live from the control statuses.
- **Maturity over time** comes from `maturity_snapshot`. Assessment and evidence decisions write
  snapshots as before. A new nightly job (23:55) writes each assessed framework's closing level,
  so the actual curve has a point for every day.
- **Planned against actual.**
  - The planned curve runs from each control's level when the roadmap was approved to its
    milestones' target levels, aggregated with the tenant's method.
  - The actual curve is the last framework snapshot of each day, plus today's live level.
  - The plan status is "on track" within ±0.1 of the planned level for today, otherwise ahead or
    behind.
- **No back-filling.** Past days are never recomputed in production. The demo seed reconstructs 30
  days of tenant-level task figures from task dates, and moves the Phase 2 assessment and the
  roadmap's approval back to July, before the work they planned. Only the seed does this, with
  the owner role and a recorded reason.

## Consequences

- A tenant's trends start on the day the worker first runs for it. The dashboard says so instead
  of drawing a flat line.
- A changed aggregation method or weight applies to today's figures at once, but past snapshots
  keep the values they were taken with.
- The rollup table grows by one row per metric and dimension value a day. For a bank with 40
  people, 10 departments and five frameworks that is at most about 40,000 rows a year, which
  needs no retention policy before the Phase 6 load tests.
