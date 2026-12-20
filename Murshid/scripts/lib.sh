# Shared helpers for the operations scripts (backup, restore, drill). Sourced, not run.
# Settings come from the environment, else from Murshid/.env; the file is read key by key, never
# sourced, so nothing in it runs.

MURSHID_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

env_value() {
  local name=$1 value=""
  if [ -n "${!name:-}" ]; then
    value=${!name}
  elif [ -f "$MURSHID_ROOT/.env" ]; then
    value=$(grep -E "^${name}=" "$MURSHID_ROOT/.env" | tail -n 1 | cut -d= -f2- || true)
    value=${value%\"}; value=${value#\"}; value=${value%\'}; value=${value#\'}
  fi
  printf '%s' "$value"
}

# Runs a libpq tool against a postgres:// URL without putting the password on the command line
# (where `ps` would show it): the password goes in PGPASSWORD for that one command.
#   pg_with "$URL" psql -At -c "select 1"     (the URL's database is passed as -d)
pg_with() {
  local url=$1; shift
  local parts
  parts=$(PG_URL="$url" node -e '
    const u = new URL(process.env.PG_URL);
    const password = decodeURIComponent(u.password);
    u.password = "";
    process.stdout.write(password + "\n" + u.toString());
  ')
  local password=${parts%%$'\n'*} bare=${parts#*$'\n'}
  local tool=$1; shift
  PGPASSWORD="$password" "$tool" -d "$bare" "$@"
}

# Replaces the database name in a postgres:// URL.
url_with_db() {
  PG_URL="$1" PG_DB="$2" node -e '
    const u = new URL(process.env.PG_URL);
    u.pathname = "/" + encodeURIComponent(process.env.PG_DB);
    process.stdout.write(u.toString());
  '
}

die() {
  echo "error: $*" >&2
  exit 1
}

sha256_of() {
  sha256sum "$1" | cut -d' ' -f1
}

# Exact row counts of every table in the app and auth schemas, as one JSON object.
COUNTS_SQL="SELECT coalesce(json_object_agg(t, n ORDER BY t), '{}') FROM (
  SELECT table_schema || '.' || table_name AS t,
         (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::bigint AS n
    FROM information_schema.tables
   WHERE table_schema IN ('app', 'auth') AND table_type = 'BASE TABLE') s"

# Per chain (each tenant, and the platform): rows and the hash at its head.
HEADS_SQL="SELECT coalesce(json_object_agg(k, json_build_object('rows', n, 'head', head) ORDER BY k), '{}') FROM (
  SELECT coalesce(tenant_id::text, 'platform') AS k, count(*) AS n,
         (array_agg(encode(hash, 'hex') ORDER BY id DESC))[1] AS head
    FROM app.audit_log GROUP BY 1) s"

MIGRATION_SQL="SELECT migration_name FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1"
