#!/usr/bin/env bash
# Restores a Murshid backup into a NEW database and proves it is whole (docs/ops/BACKUP-RESTORE.md).
#
#   pnpm restore <backup-dir> --database <name> [--files-to <dir>] [--replace] [--report <file>]
#
# Checks, in order: the archives' SHA-256 sums against the manifest; the restore itself (one
# transaction, stops at the first error); the schema's migration; the row count of every table;
# every audit chain, re-hashed end to end, with its head equal to the manifest's; and, with
# --files-to, every evidence file's SHA-256 against the database. Any difference fails the run.
#
# It never writes over the live database (the one in DATABASE_OWNER_URL). To go live, point the
# DATABASE_*_URL settings at the restored database, or rename it while the app is stopped.
# Needs DATABASE_ADMIN_URL (a superuser) to create the database and its extensions.
set -euo pipefail
umask 077
source "$(dirname "$0")/lib.sh"
cd "$MURSHID_ROOT"

usage() { die "usage: pnpm restore <backup-dir> --database <name> [--files-to <dir>] [--replace] [--report <file>]"; }
[ $# -ge 1 ] || usage
backup=$1; shift
target="" files_to="" replace=0 report=""
while [ $# -gt 0 ]; do
  case $1 in
    --database) target=${2:-}; shift 2 ;;
    --files-to) files_to=${2:-}; shift 2 ;;
    --replace) replace=1; shift ;;
    --report) report=${2:-}; shift 2 ;;
    *) usage ;;
  esac
done
[ -n "$target" ] || usage
[[ $target =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || die "the database name must be lower-case letters, digits and _"
[ -f "$backup/manifest.json" ] || die "$backup/manifest.json not found"

admin_url=$(env_value DATABASE_ADMIN_URL)
owner_url=$(env_value DATABASE_OWNER_URL)
[ -n "$admin_url" ] || die "DATABASE_ADMIN_URL is not set"
[ -n "$owner_url" ] || die "DATABASE_OWNER_URL is not set"
live=$(PG_URL="$owner_url" node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.PG_URL).pathname.slice(1)))')
owner=$(PG_URL="$owner_url" node -e 'process.stdout.write(decodeURIComponent(new URL(process.env.PG_URL).username))')
[ "$target" != "$live" ] || die "refusing to restore over the live database ($live)"

started=$(date +%s)
manifest() { node -e 'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); const v=process.argv[2].split(".").reduce((o,k)=>o?.[k],m); process.stdout.write(typeof v==="string"?v:JSON.stringify(v??null))' "$backup/manifest.json" "$1"; }
[ "$(manifest format)" = "murshid-backup/1" ] || die "unknown backup format"

echo "1/6 Checking the archives' SHA-256 sums…"
for f in database.dump files.tar.gz; do
  want=$(F="$f" node -e 'const m=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(m.files[process.env.F] ?? "")' "$backup/manifest.json")
  [ -z "$want" ] && continue
  [ -f "$backup/$f" ] || die "$f is listed in the manifest but missing"
  [ "$(sha256_of "$backup/$f")" = "$want" ] || die "$f does not match its SHA-256 in the manifest"
done

echo "2/6 Creating database $target…"
exists=$(pg_with "$admin_url" psql -X -At -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname = '$target'")
if [ "$exists" = "1" ]; then
  [ $replace = 1 ] || die "database $target exists; pass --replace to drop it first"
  pg_with "$admin_url" psql -X -q -v ON_ERROR_STOP=1 -c "DROP DATABASE \"$target\" WITH (FORCE)"
fi
pg_with "$admin_url" psql -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$target\" OWNER \"$owner\""
target_admin=$(url_with_db "$admin_url" "$target")
# As pnpm db:bootstrap does: lets status filters use indexes under row-level security
# (packages/db/src/bootstrap.ts, LEAKPROOF_ENUMS). A dump doesn't carry it.
pg_with "$target_admin" psql -X -q -v ON_ERROR_STOP=1 \
  -c "ALTER FUNCTION pg_catalog.enum_eq(anyenum, anyenum) LEAKPROOF" \
  -c "ALTER FUNCTION pg_catalog.enum_ne(anyenum, anyenum) LEAKPROOF"

echo "3/6 Restoring…"
pg_with "$target_admin" pg_restore --no-password --exit-on-error --single-transaction "$backup/database.dump"

echo "4/6 Comparing the migration and the row count of every table…"
q() { pg_with "$target_admin" psql -X -At -v ON_ERROR_STOP=1 -c "$1"; }
migration=$(q "$MIGRATION_SQL")
[ "$migration" = "$(manifest migration)" ] || die "migration $migration differs from the manifest's $(manifest migration)"
counts=$(q "$COUNTS_SQL")
COUNTS="$counts" node -e '
  const want = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).rowCounts;
  const got = JSON.parse(process.env.COUNTS);
  const diff = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((t) => want[t] !== got[t]);
  if (diff.length) { console.error("row counts differ: " + diff.map((t) => `${t} ${want[t]} → ${got[t]}`).join(", ")); process.exit(1); }
' "$backup/manifest.json"
tables=$(COUNTS="$counts" node -e 'const c=JSON.parse(process.env.COUNTS); process.stdout.write(Object.keys(c).length + " tables, " + Object.values(c).reduce((a,b)=>a+b,0) + " rows")')

echo "5/6 Re-hashing every audit chain…"
chains=$(node -e 'process.stdout.write(Object.keys(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).auditChains).join(" "))' "$backup/manifest.json")
audit_rows=0 chain_count=0
for k in $chains; do
  tenant=$k; [ "$k" = "platform" ] && tenant=""
  [[ -z $tenant || $tenant =~ ^[0-9a-f-]{36}$ ]] || die "unexpected chain key $k"
  # Two statements, one session: the tenant setting first, then the chain check that reads it.
  result=$(pg_with "$target_admin" psql -X -At -v ON_ERROR_STOP=1 \
    -c "SELECT set_config('app.tenant_id', '$tenant', false)" \
    -c "SELECT checked || '|' || coalesce(first_broken_id::text, '') FROM app.audit_verify()" | tail -n 1)
  checked=${result%%|*}; broken=${result#*|}
  head=$(q "SELECT encode(hash, 'hex') FROM app.audit_log WHERE tenant_id IS NOT DISTINCT FROM nullif('$tenant', '')::uuid ORDER BY id DESC LIMIT 1")
  want_rows=$(manifest "auditChains.$k.rows")
  want_head=$(manifest "auditChains.$k.head")
  [ -z "$broken" ] || die "audit chain $k is broken at row $broken"
  [ "$checked" = "$want_rows" ] || die "audit chain $k has $checked rows, the manifest $want_rows"
  [ "$head" = "$want_head" ] || die "audit chain $k ends at a different hash than the manifest's"
  audit_rows=$((audit_rows + checked)); chain_count=$((chain_count + 1))
done

files_checked=0
if [ -n "$files_to" ]; then
  echo "6/6 Extracting files to $files_to and checking every evidence file…"
  [ -f "$backup/files.tar.gz" ] || die "this backup has no files archive ($(manifest evidenceFiles))"
  [ -e "$files_to" ] && [ -n "$(ls -A "$files_to" 2>/dev/null)" ] && die "$files_to exists and is not empty"
  mkdir -p "$files_to"
  tar -C "$files_to" --no-same-owner -xzf "$backup/files.tar.gz"
  while IFS='|' read -r key sha; do
    [ -n "$key" ] || continue
    case $key in /* | *..*) die "unsafe storage key $key" ;; esac
    [ -f "$files_to/$key" ] || die "evidence file missing: $key"
    [ "$(sha256_of "$files_to/$key")" = "$sha" ] || die "evidence file changed: $key"
    files_checked=$((files_checked + 1))
  done < <(q "SELECT storage_key || '|' || sha256 FROM app.evidence WHERE storage_key IS NOT NULL AND sha256 IS NOT NULL")
else
  echo "6/6 Files not extracted (no --files-to)."
fi

seconds=$(( $(date +%s) - started ))
summary="restored $target from $(basename "$backup") in ${seconds}s: migration $migration; $tables match; $chain_count audit chains ($audit_rows rows) re-hashed, heads match; $files_checked evidence files match"
echo "OK: $summary."
if [ -n "$report" ]; then
  SUMMARY="$summary" SECONDS_TAKEN="$seconds" TARGET="$target" MIGRATION="$migration" CHAINS="$chain_count" AUDIT_ROWS="$audit_rows" FILES="$files_checked" TABLES="$tables" \
  node -e '
    const e = process.env;
    require("node:fs").writeFileSync(process.argv[1], JSON.stringify({ ok: true, at: new Date().toISOString(), database: e.TARGET, seconds: +e.SECONDS_TAKEN,
      migration: e.MIGRATION, tables: e.TABLES, auditChains: +e.CHAINS, auditRows: +e.AUDIT_ROWS, evidenceFiles: +e.FILES, summary: e.SUMMARY }, null, 2) + "\n");
  ' "$report"
fi
