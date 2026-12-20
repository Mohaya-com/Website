#!/usr/bin/env bash
# Backs up Murshid (docs/ops/BACKUP-RESTORE.md): the database as a pg_dump custom archive, the
# evidence files when STORAGE_DRIVER=fs, and a manifest with SHA-256 sums, row counts per table,
# the head of every audit chain and the schema's migration.
#
#   pnpm backup [directory]          default: backups/murshid-<UTC timestamp>
#
# The backup holds every tenant's data in clear: keep it on encrypted storage with access as
# tight as the database's. Secrets (SECRETS_KEYRING, BETTER_AUTH_SECRET) are not in it; they are
# backed up with the secret manager, and a restore needs the same key ring to read integration
# secrets.
set -euo pipefail
umask 077
source "$(dirname "$0")/lib.sh"
cd "$MURSHID_ROOT"

out=${1:-backups/murshid-$(date -u +%Y%m%dT%H%M%SZ)}
[ -e "$out" ] && [ -n "$(ls -A "$out" 2>/dev/null)" ] && die "$out exists and is not empty"
mkdir -p "$out"

db_url=$(env_value DATABASE_OWNER_URL)
[ -n "$db_url" ] || die "DATABASE_OWNER_URL is not set"
started=$(date -u +%Y-%m-%dT%H:%M:%SZ)

# One snapshot for the dump and the manifest: a read-only transaction exports it, pg_dump uses it,
# and the counts are read in that same transaction, so they describe exactly what was dumped.
coproc SNAP { pg_with "$db_url" psql -X -At -q -v ON_ERROR_STOP=1 2>&1; }
query() {
  printf '%s;\n' "$1" >&"${SNAP[1]}"
  local line
  IFS= read -r -t 600 line <&"${SNAP[0]}" || die "no answer from the database"
  printf '%s' "$line"
}
printf 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' >&"${SNAP[1]}"
snapshot=$(query "SELECT pg_export_snapshot()")
[[ $snapshot =~ ^[0-9A-F-]+$ ]] || die "could not export a snapshot: $snapshot"
echo "Dumping the database (snapshot $snapshot)…"
pg_with "$db_url" pg_dump --format=custom --compress=6 --no-password --snapshot="$snapshot" --file "$out/database.dump"
migration=$(query "$MIGRATION_SQL")
counts=$(query "$COUNTS_SQL")
heads=$(query "$HEADS_SQL")
[[ $counts == \{* && $heads == \{* ]] || die "could not read the manifest's counts: $counts $heads"
printf 'COMMIT;\n\\q\n' >&"${SNAP[1]}"
wait "$SNAP_PID" 2>/dev/null || true

driver=$(env_value STORAGE_DRIVER)
files_note="none"
if [ "${driver:-fs}" = "fs" ]; then
  root=$(env_value STORAGE_FS_ROOT)
  root=${root:-.data/files}
  if [ -d "$root" ]; then
    echo "Archiving files from $root…"
    tar -C "$root" -czf "$out/files.tar.gz" .
    files_note="files.tar.gz"
  fi
else
  files_note="s3: back up the bucket with the object store's versioning and replication"
fi

dump_sha=$(sha256_of "$out/database.dump")
files_sha=""
[ -f "$out/files.tar.gz" ] && files_sha=$(sha256_of "$out/files.tar.gz")

STARTED="$started" FINISHED="$(date -u +%Y-%m-%dT%H:%M:%SZ)" MIGRATION="$migration" COUNTS="$counts" HEADS="$heads" \
DUMP_SHA="$dump_sha" FILES_SHA="$files_sha" FILES_NOTE="$files_note" DRIVER="${driver:-fs}" \
PG_VERSION="$(pg_dump --version)" node -e '
  const e = process.env;
  const manifest = {
    format: "murshid-backup/1",
    startedAt: e.STARTED,
    finishedAt: e.FINISHED,
    migration: e.MIGRATION,
    pgDump: e.PG_VERSION,
    storageDriver: e.DRIVER,
    files: { "database.dump": e.DUMP_SHA, ...(e.FILES_SHA ? { "files.tar.gz": e.FILES_SHA } : {}) },
    evidenceFiles: e.FILES_NOTE,
    rowCounts: JSON.parse(e.COUNTS),
    auditChains: JSON.parse(e.HEADS),
  };
  require("node:fs").writeFileSync(process.argv[1], JSON.stringify(manifest, null, 2) + "\n");
' "$out/manifest.json"

size=$(du -sh "$out" | cut -f1)
echo "Backup written to $out ($size): migration $migration."
