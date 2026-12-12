# Backup and restoration

The Supabase **free plan includes no downloadable backups** (daily backups start on the Pro plan). Supabase's
own guidance for free projects is to export the data regularly and keep off-site copies. This project does
that with two scripts.

## What is backed up
| File | Contents |
|---|---|
| `mohaya-<stamp>.app.dump` | schemas `public` and `app`: every table and row, functions, RLS policies, grants, triggers (pg_dump custom format) |
| `mohaya-<stamp>.auth.dump` | `auth.users` and `auth.identities` rows (password hashes, so people can still sign in after a restore) |
| `mohaya-<stamp>.manifest` | row count per table, used to verify a restore |

Not included: Storage files (maintenance photos; download them from the `maintenance` bucket with the Supabase
CLI or dashboard if needed) and Edge Function secrets (keep those in a password manager).

## Make a backup
Requirements: `pg_dump`/`psql` **17 or newer** (staging runs PostgreSQL 17.12).
```bash
cd mohaya-compound
export SUPABASE_DB_URL='postgresql://postgres.<ref>:<db-password>@<pooler-host>:5432/postgres'   # Dashboard → Connect → Session pooler
scripts/backup.sh            # writes backups/mohaya-<UTC stamp>.*  (backups/ is git-ignored)
```
Never commit the connection string or the dump files. Once real data exists, the dumps contain personal data:
encrypt them before they leave the machine, for example `gpg --symmetric --cipher-algo AES256 <file>`, and keep
copies in an approved location (inside Saudi Arabia if required by the PDPL review).

Suggested schedule: daily during a pilot (cron or a scheduled GitHub Actions job using an encrypted repository
secret for `SUPABASE_DB_URL`), weekly for staging, and always before applying a migration.

## Test a restore (do this regularly)
```bash
scripts/restore-test.sh backups/mohaya-<stamp>
```
It creates a throw-away database on a **local** PostgreSQL (`RESTORE_ADMIN_URL`, default
`postgres://postgres@localhost:54329/postgres`), loads the Supabase role/auth shim, restores the accounts and
then the app schemas, and checks that:
- every table has the same row count as the manifest;
- the audit log hash chain still verifies (`verify_audit_chain()`);
- every public table still has RLS enabled;
- `anon` still has no table grants.

**Last run** (2026-12-11, cloud container, synthetic database built from all migrations + seed, PostgreSQL 16):
`row counts: ok (24 tables)`, `audit chain: ok`, `public tables without RLS: 0`, `anon table grants: 0`,
`RESTORE TEST PASSED`. A backup of the staging project itself could not be taken from the container (its direct
database host is not reachable from there and needs the database password); run `scripts/backup.sh` from an
approved machine and then the restore test.

## Restore into a Supabase project (disaster recovery)
1. Create a new project (or pause writes on the old one). Enable `pg_cron` and `pg_net`.
2. Restore accounts first, then the app:
   ```bash
   pg_restore --dbname "$NEW_DB_URL" --data-only --disable-triggers --no-owner backups/mohaya-<stamp>.auth.dump
   pg_restore --dbname "$NEW_DB_URL" --no-owner backups/mohaya-<stamp>.app.dump
   ```
   On a project that already ran the migrations, restore data only (`--data-only --disable-triggers`) instead.
3. Re-create the cron jobs if they are missing (see `DEPLOYMENT.md` §4), re-deploy the Edge Functions and set
   their secrets, and point the web app's `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` at the new project.
4. Check: sign in with each role, `select public.verify_audit_chain()` returns null, Advisors show no new
   security findings.

## Secure deletion
Data-retention deletes run daily (`app.apply_retention`, see `SECURITY.md`). Old backups must follow the same
retention: delete dumps older than the longest retention period (12 months) and any copy that held identity
data longer than allowed.
