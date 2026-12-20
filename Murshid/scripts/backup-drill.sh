#!/usr/bin/env bash
# The backup drill (docs/ops/BACKUP-RESTORE.md): backs up the running database, restores it into a
# scratch database with every check in restore.sh, then drops the scratch copy and the files.
#
#   pnpm backup:drill [--record]   --record appends the result to docs/ops/BACKUP-DRILL.md
#   DRILL_ENVIRONMENT=staging pnpm backup:drill --record   labels the row (default "local")
set -euo pipefail
umask 077
source "$(dirname "$0")/lib.sh"
cd "$MURSHID_ROOT"

record=0
[ "${1:-}" = "--record" ] && record=1
stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=$(mktemp -d "${TMPDIR:-/tmp}/murshid-drill.XXXXXX")
target="murshid_drill_$(date -u +%Y%m%d%H%M%S)"
admin_url=$(env_value DATABASE_ADMIN_URL)

cleanup() {
  pg_with "$admin_url" psql -X -q -c "DROP DATABASE IF EXISTS \"$target\" WITH (FORCE)" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

t0=$(date +%s)
bash scripts/backup.sh "$work/backup"
t1=$(date +%s)
bash scripts/restore.sh "$work/backup" --database "$target" --files-to "$work/files" --report "$work/report.json"
t2=$(date +%s)

size=$(du -sh "$work/backup" | cut -f1)
summary=$(node -e 'process.stdout.write(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")).summary)' "$work/report.json")
row="| $(date -u +%Y-%m-%d) | ${DRILL_ENVIRONMENT:-local} | $size | $((t1 - t0))s | $((t2 - t1))s | ${summary#restored * from * in *s: } |"
echo
echo "Drill passed: backup $((t1 - t0))s, restore and checks $((t2 - t1))s, $size."
if [ $record = 1 ]; then
  echo "$row" >> docs/ops/BACKUP-DRILL.md
  echo "Recorded in docs/ops/BACKUP-DRILL.md (drill $stamp)."
else
  echo "$row"
fi
