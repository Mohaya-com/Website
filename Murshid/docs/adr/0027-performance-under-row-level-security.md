# 0027. Performance under row-level security: leakproof enum equality, aggregates in SQL, and an audit checkpoint

**Status:** accepted, Phase 6.

## Context

The Phase 6 load test ([docs/load/phase6-load.md](../load/phase6-load.md)) grew Demo Bank to
50,000 tasks and 100,000 ITSM records. On the code Phase 5 left, dashboards took 3.6 s at the
95th percentile against a target of 2 s. Three causes accounted for most of it:

1. **Row-level security disabled index conditions.** PostgreSQL evaluates a policy's condition
   before a query's own conditions, unless those conditions' operators are marked leakproof.
   Enum equality isn't, so `status = 'open'` was applied after reading the tenant's whole table.
   The open incidents took 51 ms to find among 86,000 instead of 0.1 ms.
2. **Aggregation in Node.js.** Several pages loaded every row (a team's tasks, a month's
   incidents, every evidence link) to count or group them in JavaScript.
3. **The audit viewer re-hashed the whole chain** on every visit: 1.3 s at 250,000 entries, and
   growing with the log.

## Decision

- **Mark `enum_eq` and `enum_ne` leakproof**, per database, at bootstrap and on restore. Enum
  equality compares two OIDs. It can't raise an error or reveal anything about the row, which is
  what leakproof promises. It needs a superuser, so it lives in `pnpm db:bootstrap`,
  `deploy/sql/bootstrap.sql` and `scripts/restore.sh`. Where nobody can run it, Murshid is still
  correct, only slower.
- **Aggregate in SQL.** Counts, groups and the SLA report's monthly figures are tagged
  `$queryRaw` aggregates. Related rows for a list are loaded with one query per relation, never
  one per row. Lists show a fixed number of rows and say so when the list is cut.
- **An audit checkpoint.** The nightly job verifies each chain in full, as before, and records
  how far it reached and that entry's hash in `app.audit_checkpoint`. Only
  `app.audit_checkpoint_refresh()` writes it, and the runtime roles can't. The viewer checks
  that the checkpoint still matches its entry, then re-hashes only the entries written since.
  `app.audit_verify()`, the full check, remains for restores and tests.
- **Indexes the test asked for:** SLA timers by record, tasks by status and completion date,
  tasks by creation date.

## Consequences

- Dashboards fell to 0.81 s at the 95th percentile with 50 virtual users on one process. The
  database time per pass over all pages fell from 2,829 ms to 552 ms. Node.js CPU is now the
  limit (about 36 ms a request), so scaling is horizontal ([docs/ops/SIZING.md](../ops/SIZING.md)).
- A new enum filter is fast only on a database that had the leakproof step: one more thing to
  check after a manual restore.
- Between nightly runs, the viewer re-hashes only the day's entries and checks the checkpoint
  entry itself. An older entry altered during the day shows up at the next nightly full check,
  not at once. The full check still runs every night, and on every restore.
