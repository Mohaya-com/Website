#!/usr/bin/env bash
# Everyday tasks for QuPetra on one server (docs/ops/SINGLE-SERVER.md). Run it without arguments
# for the list.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

die() { echo "error: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: ./manage.sh <task>

  First data (choose one, once)
    demo              fill the system with the fictional Demo Bank
    organisation      create your own, empty organisation

  Demo
    demo-code         the current six-digit code for the demo's administrators and executives
    demo-reset-access give every demo person the password from .env again and sign them out

  People
    reset-two-step <email>  let someone who lost their authenticator phone set it up again

  Backups
    backup-now        make one backup now, in the backups folder
    backup-on         make one every day
    backup-off        stop the daily backup
    restore <name>    go back to a backup, e.g. ./manage.sh restore qupetra-2027-01-15-023000
    forget-old-data   delete the previous data that restores kept
EOF
}

[ -f .env ] || die ".env is missing. Run ./setup.sh first."
# A file made with nano is readable by every user of the server.
chmod 600 .env

setting() { sed -n "s/^$1=//p" .env | tail -n 1; }

# </dev/null: otherwise it would swallow the answers typed for the questions that follow.
sql() { docker compose exec -T postgres psql -X -At -v ON_ERROR_STOP=1 -U postgres -d murshid -c "$1" </dev/null; }

ready() { docker compose ps --status running --services | grep -qx web || die "the system isn't running. Start it: docker compose up -d --build"; }

confirm() {
  local answer
  read -rp "$1 Type yes to go on: " answer
  [ "$answer" = "yes" ] || die "stopped, nothing was changed"
}

EMAIL='^[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,63}$'

holds_demo() { [ "$(sql "SELECT count(*) FROM app.tenant WHERE slug = 'demo-bank'")" != "0" ]; }

# Runs in the background, so a lost connection doesn't stop it half-way. A second call follows the
# run that is there. Its messages hold the demo's password, so it is removed once they were shown.
demo() {
  local job code
  ready
  job=$(docker compose config | sed -n 's/^name: //p')-demo-seed
  if docker container inspect "$job" >/dev/null 2>&1; then
    echo "Showing the run that was started earlier."
  else
    docker compose run -d --no-deps --name "$job" demo >/dev/null
  fi
  docker logs -f "$job"
  code=$(docker wait "$job")
  docker rm "$job" >/dev/null
  [ "$code" = "0" ] || die "the demo was not filled in (exit code $code). See the message above."
}

# Asks until something is typed; removes spaces at both ends.
ask() {
  local value=""
  while [ -z "$value" ]; do read -rp "$2" value || die "stopped, nothing was changed"; done
  printf -v "$1" '%s' "$value"
}

organisation() {
  ready
  if holds_demo; then
    die "this server holds the demo. Don't mix the two: see \"From demo to your own organisation\" in the guide."
  fi
  local slug ar en email name existing
  ask slug "Short name, small English letters, digits and - (e.g. acme): "
  [[ $slug =~ ^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$ ]] ||
    die "'$slug' can't be the short name. Use 3 to 50 small English letters, digits and -, without spaces, e.g. my-company"
  ask ar "Organisation's name in Arabic: "
  ask en "Organisation's name in English: "
  ask email "Administrator's email: "
  [[ $email =~ $EMAIL ]] || die "'$email' is not an email address"
  ask name "Administrator's full name: "
  echo
  echo "  Short name:     $slug"
  echo "  Arabic name:    $ar"
  echo "  English name:   $en"
  echo "  Administrator:  $name"
  echo "  Their email:    $email"
  echo
  existing=$(sql "SELECT string_agg(slug, ', ' ORDER BY slug) FROM app.tenant")
  if [ -n "$existing" ]; then
    echo "This server already has: $existing"
    echo "The same short name adds one more administrator there. Another one creates another organisation."
  fi
  confirm "Create this? Check every letter of the email."
  # Provisioning generates the first password and shows it once, because this is a terminal.
  docker compose run --rm --no-deps provision --tenant "$slug" --name-ar "$ar" --name-en "$en" \
    --admin-email "$email" --admin-name "$name"
  echo
  echo "Sign in now at https://$(setting APP_DOMAIN) and set up two-step verification."
}

reset_two_step() {
  local email=${1:-}
  email=${email,,}
  # The pattern leaves no quote or backslash that could end the SQL text below.
  [[ $email =~ $EMAIL ]] || die "give the person's email, e.g. ./manage.sh reset-two-step owner@acme.example"
  ready
  # Their password is the shared one, so any guest could then enrol a phone on these accounts.
  if holds_demo; then die "this server holds the demo. Use ./manage.sh demo-reset-access instead."; fi
  [ "$(sql "SELECT count(*) FROM auth.\"user\" WHERE email = '$email'")" = "1" ] || die "nobody here has the email $email"
  confirm "This removes the two-step verification of $email and signs them out."
  # One transaction: psql sends the text of one -c as a whole.
  sql "DELETE FROM auth.two_factor WHERE user_id = (SELECT id FROM auth.\"user\" WHERE email = '$email');
       DELETE FROM auth.session WHERE user_id = (SELECT id FROM auth.\"user\" WHERE email = '$email');
       UPDATE auth.\"user\" SET two_factor_enabled = false WHERE email = '$email'" >/dev/null
  echo "Done. $email should sign in with their password now, and set up the new phone straight away."
}

# Also closes a folder that was copied here from another computer.
backups_folder() { mkdir -p backups; chmod 700 backups; }

set_profiles() {
  if grep -q '^COMPOSE_PROFILES=' .env; then sed -i "s/^COMPOSE_PROFILES=.*/COMPOSE_PROFILES=$1/" .env
  else echo "COMPOSE_PROFILES=$1" >>.env; fi
}

backup_on() {
  backups_folder
  set_profiles backup
  docker compose up -d --build --no-deps backup
  echo "The daily backup is on, at $(setting BACKUP_TIME) Riyadh time. If there is none from the last day, one starts now."
}

backup_off() {
  # --volumes: only the unnamed, empty one that the PostgreSQL image adds; the data volumes stay.
  docker compose rm --stop --force --volumes backup
  set_profiles ""
  echo "The daily backup is off. Existing backups are still in the backups folder."
}

restore() {
  local name=${1:-}
  name=${name%/}; name=${name##*/}
  [ -n "$name" ] && [ -f "backups/$name/manifest.json" ] || { echo "Backups on this server:"; ls -1 backups; die "give the name of one of them"; }
  confirm "This replaces everything in the system with $name. People are signed out meanwhile."
  docker compose build -q restore
  docker compose stop web worker backup
  if docker compose run --rm restore restore "$name"; then
    # Runs the migrations as well, so an older backup is brought up to date.
    docker compose up -d
    echo "The system is starting with the restored data."
  else
    docker compose up -d
    die "the restore did not finish. The system is starting again with the data it had."
  fi
}

case ${1:-} in
  demo) demo ;;
  demo-code) ready; docker compose run --rm --no-deps demo --code ;;
  demo-reset-access)
    ready
    confirm "This signs out everybody who uses the demo and puts back the password from .env."
    docker compose run --rm --no-deps demo --reset-access ;;
  reset-two-step) reset_two_step "${2:-}" ;;
  organisation | organization) organisation ;;
  backup-now) backups_folder; docker compose run --rm --build --no-deps backup now ;;
  backup-on) backup_on ;;
  backup-off) backup_off ;;
  restore) restore "${2:-}" ;;
  forget-old-data) confirm "This deletes the data from before your last restores."; docker compose run --rm restore forget-old-data ;;
  *) usage; [ $# -eq 0 ] || exit 1 ;;
esac
