#!/usr/bin/env bash
# Logical backup of the Mohaya Compound database (Supabase free plan has no downloadable backups).
#
#   SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@<pooler-host>:5432/postgres' scripts/backup.sh
#
# Writes to backups/ (git-ignored):
#   mohaya-<stamp>.app.dump   schemas public + app (tables, data, functions, policies, grants), pg_dump custom format
#   mohaya-<stamp>.auth.dump  auth.users + auth.identities data (password hashes; needed so people can still sign in)
#   mohaya-<stamp>.manifest   row counts per table, used by scripts/restore-test.sh
# Needs pg_dump/psql at least as new as the server (staging runs PostgreSQL 17).
# The files contain personal data once real data exists: keep them encrypted and off-site (see docs/BACKUP.md).
set -euo pipefail
: "${SUPABASE_DB_URL:?set SUPABASE_DB_URL (Supabase dashboard > Connect > Session pooler). Never commit it.}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${BACKUP_DIR:-$ROOT/backups}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$OUT"
umask 077

pg_dump "$SUPABASE_DB_URL" --format=custom --schema=public --schema=app --file "$OUT/mohaya-$STAMP.app.dump"
pg_dump "$SUPABASE_DB_URL" --format=custom --data-only --table=auth.users --table=auth.identities \
  --file "$OUT/mohaya-$STAMP.auth.dump"

psql "$SUPABASE_DB_URL" -X -A -t -F ' ' -v ON_ERROR_STOP=1 -c "
  select n.nspname || '.' || c.relname, (xpath('/row/c/text()',
         query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind = 'r' and n.nspname in ('public', 'app') order by 1" > "$OUT/mohaya-$STAMP.manifest"

echo "backup written: $OUT/mohaya-$STAMP.{app.dump,auth.dump,manifest}"
