#!/usr/bin/env bash
# Restores a backup into a fresh, throw-away database and checks it (restoration test).
#
#   scripts/restore-test.sh backups/mohaya-<stamp>
#   RESTORE_ADMIN_URL=postgres://postgres@localhost:54329/postgres (default) — a local PostgreSQL, never production.
#
# Checks: every table restored with the same row count as the manifest, the audit hash chain verifies,
# RLS is still enabled on every public table, and no table is readable by anon.
set -euo pipefail
PREFIX="${1:?usage: scripts/restore-test.sh backups/mohaya-<stamp>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ADMIN_URL="${RESTORE_ADMIN_URL:-postgres://postgres@localhost:54329/postgres}"
DB="${RESTORE_DB_NAME:-mohaya_restore_test}"
URL="${ADMIN_URL%/*}/$DB"

psql "$ADMIN_URL" -X -q -v ON_ERROR_STOP=1 -c "drop database if exists $DB with (force)" -c "create database $DB"
# Supabase-like roles and auth schema (the same shim the database tests use).
psql "$URL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/auth-shim.sql"
# The dump recreates the public schema (with its grants) itself.
psql "$URL" -X -q -v ON_ERROR_STOP=1 -c "drop schema public cascade"
# Accounts first: profiles reference auth.users.
if [ -s "$PREFIX.auth.dump" ]; then
  pg_restore --dbname "$URL" --data-only --disable-triggers --no-owner "$PREFIX.auth.dump" || \
    echo "note: auth data restore reported differences (shim schema is smaller than Supabase's auth schema)"
fi
pg_restore --dbname "$URL" --exit-on-error --no-owner "$PREFIX.app.dump"

fail=0
while read -r table expected; do
  got="$(psql "$URL" -X -A -t -c "select count(*) from $table")"
  if [ "$got" != "$expected" ]; then echo "MISMATCH $table: expected $expected, got $got"; fail=1; fi
done < "$PREFIX.manifest"
echo "row counts: $( [ $fail = 0 ] && echo ok || echo FAILED ) ($(wc -l < "$PREFIX.manifest") tables)"

broken="$(psql "$URL" -X -A -t -c "select coalesce(public.verify_audit_chain()::text, 'ok')")"
echo "audit chain: $broken"; [ "$broken" = "ok" ] || fail=1

no_rls="$(psql "$URL" -X -A -t -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity")"
echo "public tables without RLS: $no_rls"; [ "$no_rls" = "0" ] || fail=1

anon="$(psql "$URL" -X -A -t -c "select count(*) from information_schema.role_table_grants
  where grantee = 'anon' and table_schema in ('public', 'app')")"
echo "anon table grants: $anon"; [ "$anon" = "0" ] || fail=1

[ $fail = 0 ] && echo "RESTORE TEST PASSED ($DB)" || { echo "RESTORE TEST FAILED ($DB)"; exit 1; }
