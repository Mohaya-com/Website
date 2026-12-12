#!/usr/bin/env bash
# Recreates a local test database on plain PostgreSQL (no Docker) and applies
# the Supabase auth shim, all migrations and the synthetic seed.
# Usage: DATABASE_URL=postgres://postgres@localhost:54329/postgres scripts/db-local-reset.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ADMIN_URL="${DATABASE_URL:-postgres://postgres@localhost:54329/postgres}"
DB="${TEST_DB_NAME:-mohaya_test}"
BASE="${ADMIN_URL%/*}"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB with (force)" -c "create database $DB"
URL="$BASE/$DB"
psql "$URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/tests/auth-shim.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql "$URL" -v ON_ERROR_STOP=1 -q -f "$f"
done
psql "$URL" -v ON_ERROR_STOP=1 -q -f "$ROOT/supabase/seed.sql"
echo "ready: $URL"
