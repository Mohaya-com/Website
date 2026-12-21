-- Murshid: database bootstrap for a DBA (docs/ops/INSTALL.md, step 2).
--
-- Creates the three login roles, the database and its schemas, and installs pgvector. Run it once
-- per environment as a superuser (on a managed PostgreSQL, its administrator role), with psql 15 or
-- later. It is safe to run again: it creates what is missing and resets the three passwords.
--
--   export MURSHID_OWNER_PASSWORD=… MURSHID_APP_PASSWORD=… MURSHID_PLATFORM_PASSWORD=…
--   psql "host=db.bank.example dbname=postgres user=postgres sslmode=verify-full" \
--        -v dbname=murshid -f deploy/sql/bootstrap.sql
--
-- The passwords come from the environment so they don't appear in the process list or the shell
-- history. Use long random values (openssl rand -hex 32: hex needs no escaping in a URL) and put
-- them in the connection URLs of the Kubernetes Secret: DATABASE_OWNER_URL, DATABASE_URL and
-- DATABASE_PLATFORM_URL.
--
-- The role names are fixed: the migrations grant privileges to murshid_app and murshid_platform.
--   murshid_owner     owns every table; used only by the migration job and one-off commands
--   murshid_app       the web and worker processes; every query passes row-level security
--   murshid_platform  global framework content and tenant lifecycle
-- None of them is a superuser, and none may bypass row-level security.

\set ON_ERROR_STOP on
\set QUIET on

\if :{?dbname}
\else
  \set dbname murshid
\endif

\getenv owner_password MURSHID_OWNER_PASSWORD
\getenv app_password MURSHID_APP_PASSWORD
\getenv platform_password MURSHID_PLATFORM_PASSWORD
\if :{?owner_password}
\else
  DO $$BEGIN RAISE EXCEPTION 'MURSHID_OWNER_PASSWORD is not set'; END$$;
\endif
\if :{?app_password}
\else
  DO $$BEGIN RAISE EXCEPTION 'MURSHID_APP_PASSWORD is not set'; END$$;
\endif
\if :{?platform_password}
\else
  DO $$BEGIN RAISE EXCEPTION 'MURSHID_PLATFORM_PASSWORD is not set'; END$$;
\endif

-- Roles: created, or their password reset.
SELECT format(
         '%s ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION',
         CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.name) THEN 'ALTER' ELSE 'CREATE' END,
         r.name, r.password)
  FROM (VALUES ('murshid_owner', :'owner_password'),
               ('murshid_app', :'app_password'),
               ('murshid_platform', :'platform_password')) AS r(name, password)
\gexec

-- The database, owned by murshid_owner.
SELECT format('CREATE DATABASE %I OWNER murshid_owner ENCODING ''UTF8'' TEMPLATE template0', :'dbname')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'dbname')
\gexec

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'dbname') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO murshid_owner, murshid_app, murshid_platform', :'dbname') \gexec
-- The owner creates schemas and the trusted pg_trgm extension during the migrations.
SELECT format('GRANT CREATE ON DATABASE %I TO murshid_owner', :'dbname') \gexec

\connect :dbname
\set ON_ERROR_STOP on

-- pgvector is not a trusted extension: only a superuser can install it (knowledge embeddings).
CREATE EXTENSION IF NOT EXISTS vector SCHEMA public;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT ALL ON SCHEMA public TO murshid_owner;
CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION murshid_owner;
CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION murshid_owner;

-- Performance under row-level security (docs/load/README.md). Enum equality is an OID comparison
-- that can't fail or reveal anything, but PostgreSQL doesn't mark it leakproof, so with RLS every
-- `status = …` filter reads the tenant's whole table instead of using an index. Applies to this
-- database only; repeat it after restoring a dump into a new database (scripts/restore.sh does).
-- Needs a real superuser. Where nobody has one, skip these two lines: Murshid stays correct, only
-- slower on large tables.
ALTER FUNCTION pg_catalog.enum_eq(anyenum, anyenum) LEAKPROOF;
ALTER FUNCTION pg_catalog.enum_ne(anyenum, anyenum) LEAKPROOF;

\unset owner_password
\unset app_password
\unset platform_password
\echo 'Murshid database ready: roles murshid_owner, murshid_app and murshid_platform; schemas app and auth; pgvector installed.'
\echo 'Next: the migration job (helm install) creates the tables.'
