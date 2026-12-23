#!/usr/bin/env bash
# Prepares QuPetra on this server: writes .env with fresh random secrets (docs/ops/SINGLE-SERVER.md).
#
#   ./setup.sh                                  asks for the domain and an email address
#   ./setup.sh app.example.com you@example.com  the same, without questions
#
# Safe to run again: the contents of an existing .env are never changed. It starts nothing.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")"

die() { echo "error: $*" >&2; exit 1; }

[ $# -le 2 ] || die "usage: ./setup.sh [domain] [email]"

command -v docker >/dev/null || die "Docker is not installed. See docs/ops/SINGLE-SERVER.md, step 4."
docker compose version >/dev/null 2>&1 || die "Docker's compose plugin is missing. See docs/ops/SINGLE-SERVER.md, step 4."
docker info >/dev/null 2>&1 || die "Docker is not running, or you are not root. Run: sudo -i"
command -v openssl >/dev/null || die "openssl is missing. Run: apt-get install -y openssl"

if [ -e .env ]; then
  # A file made with nano is readable by every user of the server.
  chmod 600 .env
  echo ".env already exists, so its contents were not changed."
  current=$(sed -n 's/^APP_DOMAIN=//p' .env | tail -n 1)
  echo "This server's address: https://$current"
  echo
  echo "Wrong domain or email? Run: nano .env"
  echo "Correct APP_DOMAIN, ACME_EMAIL and MAIL_FROM, and save. If the system is already started, then run:"
  echo "  docker compose up -d"
  exit 0
fi

# New secrets can't open an old database: stop before locking the owner out of their own data.
project=${COMPOSE_PROJECT_NAME:-qupetra}
if docker volume inspect "${project}_pgdata" >/dev/null 2>&1; then
  die "this server already has QuPetra data, but .env is missing. Put your saved copy of .env back in $PWD (new passwords would not open the old data)."
fi

domain=${1:-} email=${2:-}
if [ -z "$domain" ]; then
  [ -t 0 ] || die "usage: ./setup.sh <domain> <email>"
  read -rp "Domain for the system (e.g. app.qupetra.com): " domain
fi
domain=${domain,,}
[[ $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] ||
  die "'$domain' is not a domain name. Write it without https:// and without a / at the end."
if [ -z "$email" ]; then
  [ -t 0 ] || die "usage: ./setup.sh <domain> <email>"
  read -rp "Your email address (for certificate notices): " email
fi
[[ $email =~ ^[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,63}$ ]] || die "'$email' is not an email address"

hex() { openssl rand -hex "$1"; }
key_id=k$(date +%Y)a

tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
cat >"$tmp" <<EOF
# QuPetra settings and secrets for this server, written by setup.sh on $(date +%F).
# Keep a copy somewhere safe, away from this server (a password manager). Never share it or put it
# in git. Without BETTER_AUTH_SECRET and SECRETS_KEYRING, a restored backup is only partly usable.
# After a change, run: docker compose up -d

APP_DOMAIN=$domain
ACME_EMAIL=$email

# Made for this server. Don't change them once the system has started.
POSTGRES_PASSWORD=$(hex 32)
MURSHID_OWNER_PASSWORD=$(hex 32)
MURSHID_APP_PASSWORD=$(hex 32)
MURSHID_PLATFORM_PASSWORD=$(hex 32)
REDIS_PASSWORD=$(hex 32)
BETTER_AUTH_SECRET=$(hex 32)
SECRETS_KEYRING=$key_id:$(openssl rand -base64 32)
SECRETS_ACTIVE_KEY=$key_id

# Demo only (./manage.sh demo): the demo people's password, and the two-step secret of its
# administrators and executives.
SEED_PASSWORD=$(hex 10)
SEED_TOTP_SECRET=$(hex 10)

# Email (optional). While SMTP_HOST is empty the system works but sends no email. Put a password
# with special characters between single quotes.
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM='QuPetra <no-reply@$domain>'

# Claude for the advisor (optional, paid, and sends text outside this server). Demo Bank doesn't need it.
ANTHROPIC_API_KEY=

# Daily backup: ./manage.sh backup-on fills in the first line. Riyadh time.
COMPOSE_PROFILES=
BACKUP_TIME=02:30
BACKUP_KEEP_DAYS=14
EOF
chmod 600 "$tmp"
# -n: if another run got there first, keep its file.
mv -n "$tmp" .env
[ ! -e "$tmp" ] || die ".env appeared while this was running; it was left as it is"
trap - EXIT
mkdir -p -m 700 backups

echo "Done. Settings and new random secrets are in $PWD/.env"
echo
address=$(getent ahostsv4 "$domain" | awk 'NR==1{print $1}' || true)
if [ -n "$address" ]; then
  echo "$domain points to $address. That must be this server's public address."
else
  echo "$domain doesn't point anywhere yet. Add the DNS record (step 2 of the guide) before you start."
fi
echo
echo "Next, start the system:"
echo "  docker compose up -d --build"
