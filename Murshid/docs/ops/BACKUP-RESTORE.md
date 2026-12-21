# Backup and restore

Murshid keeps its state in two places: PostgreSQL (every table, the audit chains, the search
indexes) and the evidence store (uploaded files and generated packages, written once). Redis
holds only queues, rate-limit counters and locks, so it doesn't need a backup. Secrets are
not in a backup: they are kept in the secret manager (KEY-ROTATION.md).

## What to run

| Command | Does |
| --- | --- |
| `pnpm backup [dir]` | `pg_dump` (custom format) plus, with `STORAGE_DRIVER=fs`, a tar of the evidence files and a manifest |
| `pnpm restore <dir> --database <name> [--files-to <dir>]` | Restores into a new database and checks it end to end |
| `pnpm backup:drill [--record]` | Backup, then restore into a scratch database, every check, clean-up; `--record` logs it in BACKUP-DRILL.md |

All three read settings from the environment, or else from `.env`, which they read key by key
and never `source`. Passwords are passed to the PostgreSQL tools in `PGPASSWORD` for one command,
never on the command line. Output files are created mode 600.

**The manifest.** `manifest.json` records the migration and the SHA-256 of each archive. It
also records the exact row count of every table in `app` and `auth`, and the row count and
head hash of every audit chain (one per tenant, plus the platform's). The counts come from the
same database snapshot as the dump: the script exports a snapshot in a read-only transaction,
and `pg_dump --snapshot` uses it. So the manifest describes exactly what was dumped, even while
people keep working.

**The restore's checks**, in order. Any difference stops the run with an error:

1. Each archive's SHA-256 matches the manifest.
2. The target is a new database, never the live one (`--replace` drops a previous scratch copy
   with that name).
3. `pg_restore --single-transaction --exit-on-error`: all or nothing.
4. The migration and the row count of every table match the manifest.
5. Every audit chain is re-hashed from its first row with `app.audit_verify()`, and its head
   matches the manifest. A backup that was edited after it was taken, or restored partially,
   fails here.
6. With `--files-to`, every evidence file's SHA-256 matches the hash stored in the database
   when it was uploaded.

The restore needs `DATABASE_ADMIN_URL` (a superuser) to create the database and the `vector`
extension. The login roles must exist on the target server (`pnpm db:bootstrap` creates
them): the dump keeps ownership and grants, so RLS and the role separation work at once.

## Production schedule

The scripts are the logical layer, and they are what the drill proves. In production, add the
database platform's physical backups for point-in-time recovery:

| Layer | Frequency | Retention | Purpose |
| --- | --- | --- | --- |
| WAL archiving and base backups (pgBackRest, Barman, or the managed service's PITR) | Continuous; base backup daily | 35 days | Recovery to any minute (RPO of a few minutes) |
| `pnpm backup` (logical) | Daily, after the 23:55 maturity snapshot | 90 days; monthly copies 7 years | Portable copy, drill, long-term archive |
| Evidence store | Object store with versioning and Object Lock (S3 driver), or the fs volume's snapshots | As the bank's evidence retention | Files are written once; versioning protects against deletion |

Seven years is a placeholder. Set retention to the bank's own record-keeping policy, and the
compliance team should confirm it. Store backups encrypted (the backup target's server-side
encryption with KMS, or `gpg --encrypt` before upload), in the Kingdom, and away from the
primary site. Restrict access to them as tightly as access to the production database. A
backup holds every tenant's data in clear.

Keep the key ring for as long as the backups: a restored backup's integration secrets are
wrapped with the keys that were active when it was taken. Without them, the restore still
works, but those connections need their credentials entered again.

## Restoring production

1. Declare the incident in Murshid (or the bank's ITSM tool). Stop the worker, so that sweeps
   don't run against a half-restored state.
2. Restore into a new database: `pnpm restore <dir> --database murshid_restored --files-to
   <new volume>`, or do a point-in-time recovery with the platform tooling.
3. When every check passes, point `DATABASE_*_URL` (and `STORAGE_FS_ROOT`, if files were
   restored) at the restored copy. Then roll out web and worker.
4. Check `/api/health/ready` and sign in. Each tenant administrator can confirm the audit
   chain under Admin › Audit (the chain status).
5. Record the restore, its timings and the data-loss window in the incident.

## Drills

Run `pnpm backup:drill --record` monthly on staging, and after every major upgrade. It writes
one row to BACKUP-DRILL.md with the timings and the checks that passed. The timings give the
recovery time objective a measured basis; extrapolate from them by data size
([SIZING.md](SIZING.md), "Storage growth").
