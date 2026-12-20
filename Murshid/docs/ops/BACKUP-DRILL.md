# Backup drill log

Each row is one run of `pnpm backup:drill --record`: a backup of the running database, a restore
into a scratch database with every check in `scripts/restore.sh`, then clean-up. A failed drill
writes no row; its error is in the run's output and goes in an incident instead.

| Date (UTC) | Environment | Backup size | Backup | Restore + checks | Verified |
| --- | --- | --- | --- | --- | --- |
| 2026-12-20 | local | 16M | 1s | 3s | migration 20261221000001_scale; 117 tables, 26709 rows match; 10 audit chains (12185 rows) re-hashed, heads match; 143 evidence files match |
