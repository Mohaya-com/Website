#!/usr/bin/env bash
# Runs inside the backup and restore containers (compose.yml); use ./manage.sh from the server.
#
#   now               one backup into /backups
#   daily             one backup every day at BACKUP_TIME; keeps BACKUP_KEEP_DAYS days
#   check             fails when the newest finished backup is more than 26 hours old
#   restore <name>    restores /backups/<name>, checks it, and puts it in place of the live data
#   forget-old-data   deletes the copies of the previous data that restores left behind
#
# The work is done by the project's own scripts/backup.sh and scripts/restore.sh.
set -euo pipefail
umask 077
source /app/scripts/lib.sh

DATA=/app/.data

newest() { find /backups -maxdepth 2 -path '/backups/qupetra-*/manifest.json' -printf '%T@\n' | sort -n | tail -n 1 | cut -d. -f1; }

now() {
  local name partial
  name=qupetra-$(date +%Y-%m-%d-%H%M%S)
  partial=/backups/.unfinished-$name
  # A backup gets its real name only once it is complete.
  find /backups -maxdepth 1 -name ".unfinished-*" -mmin +720 -exec rm -rf {} +
  bash /app/scripts/backup.sh "$partial" || { rm -rf "$partial"; echo "BACKUP FAILED" >&2; return 1; }
  mv "$partial" "/backups/$name"
  echo "Finished: $name"
}

prune() {
  # By the date in the name, and never the newest one.
  local limit dir day
  limit=$(date -d "$BACKUP_KEEP_DAYS days ago" +%Y-%m-%d)
  find /backups -maxdepth 1 -type d -name 'qupetra-????-??-??-??????' | sort | head -n -1 | while read -r dir; do
    day=$(basename "$dir"); day=${day:8:10}
    if [[ $day < $limit ]]; then rm -rf "$dir"; echo "Deleted $(basename "$dir") (older than $BACKUP_KEEP_DAYS days)"; fi
  done
}

daily() {
  local next last
  [[ $BACKUP_TIME =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die "BACKUP_TIME must look like 02:30"
  [[ $BACKUP_KEEP_DAYS =~ ^[1-9][0-9]*$ ]] || die "BACKUP_KEEP_DAYS must be a number of days"
  last=$(newest)
  # Catches up after a day off, and gives a first backup as soon as this is turned on.
  if [ $(( $(date +%s) - ${last:-0} )) -gt 86400 ]; then { now && prune; } || true; fi
  while true; do
    next=$(date -d "today $BACKUP_TIME" +%s)
    [ "$next" -gt "$(date +%s)" ] || next=$(date -d "tomorrow $BACKUP_TIME" +%s)
    echo "Next backup: $(date -d "@$next" '+%Y-%m-%d %H:%M')"
    sleep $(( next - $(date +%s) ))
    { now && prune; } || true
  done
}

check() {
  local last; last=$(newest)
  [ -n "$last" ] && [ $(( $(date +%s) - last )) -lt 93600 ]
}

admin_sql() { pg_with "$DATABASE_ADMIN_URL" psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }

restore() {
  local name=${1:-} stamp files=()
  [[ $name =~ ^[A-Za-z0-9._-]+$ && $name != .* ]] || die "give the name of a folder in backups/"
  [ -f "/backups/$name/manifest.json" ] || die "backups/$name is not a finished backup"
  rm -rf "$DATA/files-restoring"
  [ -f "/backups/$name/files.tar.gz" ] && files=(--files-to "$DATA/files-restoring")
  # Into a new database and folder, with every check. The live data is untouched until it passes.
  bash /app/scripts/restore.sh "/backups/$name" --database murshid_restoring --replace "${files[@]}"
  stamp=$(date +%Y%m%d%H%M%S)
  if [ ${#files[@]} -gt 0 ]; then chown -R 1000:1000 "$DATA/files-restoring"; fi
  echo "Putting the restored data in place…"
  admin_sql -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('murshid', 'murshid_restoring')" >/dev/null
  # psql runs both renames as one transaction.
  admin_sql -1 -c "ALTER DATABASE murshid RENAME TO murshid_before_$stamp" -c "ALTER DATABASE murshid_restoring RENAME TO murshid"
  if [ ${#files[@]} -gt 0 ]; then
    if [ -d "$DATA/files" ]; then mv "$DATA/files" "$DATA/files-before-$stamp"; fi
    mv "$DATA/files-restoring" "$DATA/files"
  fi
  echo "Restored $name. The previous data is kept as murshid_before_$stamp."
}

forget_old_data() {
  local db
  for db in $(admin_sql -c "SELECT datname FROM pg_database WHERE datname ~ '^murshid_before_[0-9]{14}$'"); do
    admin_sql -c "DROP DATABASE \"$db\" WITH (FORCE)"
    echo "Deleted $db"
  done
  rm -rf "$DATA"/files-before-*
}

case ${1:-} in
  now) now ;;
  daily) daily ;;
  check) check ;;
  restore) restore "${2:-}" ;;
  forget-old-data) forget_old_data ;;
  *) die "unknown task: ${1:-}" ;;
esac
