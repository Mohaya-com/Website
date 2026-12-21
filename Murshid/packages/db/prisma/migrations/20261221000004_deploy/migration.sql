-- Deployment (PLAN 6.6).
--
-- 1. Rolling upgrades: the migration job runs before the new pods start, while the old pods still
-- serve. A migration that is still running no longer counts as failed, so the old pods stay ready
-- during it (the readiness probe also accepts a database that is ahead of the code; see
-- core/health). Prisma writes the error to `logs` when a migration fails; one that started over an
-- hour ago and never finished (a killed migration job) counts as failed too.

CREATE OR REPLACE FUNCTION app.migration_status()
RETURNS TABLE (latest text, applied integer, failed integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    max(m.migration_name) FILTER (WHERE m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL)::text,
    (count(*) FILTER (WHERE m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL))::integer,
    (count(*) FILTER (
      WHERE m.finished_at IS NULL AND m.rolled_back_at IS NULL
        AND (m.logs IS NOT NULL OR m.started_at < now() - interval '1 hour')
    ))::integer
  FROM public._prisma_migrations m;
END
$$;

REVOKE ALL ON FUNCTION app.migration_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.migration_status() TO murshid_app, murshid_platform;

-- 2. The running app no longer needs the owner role. SCIM renames a person only when the tenant
-- renaming them is the only one they belong to; that check looks across tenants, so it is this
-- narrow function instead of an owner connection. It answers yes or no for one person who is a
-- member of the calling tenant, and nothing else.
CREATE FUNCTION app.user_in_other_tenant(p_user_id uuid)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT app.current_tenant_id() IS NOT NULL
       AND EXISTS (SELECT 1 FROM app.tenant_membership m
                    WHERE m.user_id = p_user_id AND m.tenant_id = app.current_tenant_id())
       AND EXISTS (SELECT 1 FROM app.tenant_membership m
                    WHERE m.user_id = p_user_id AND m.tenant_id <> app.current_tenant_id()
                      AND m.status <> 'left')
  $$;

REVOKE ALL ON FUNCTION app.user_in_other_tenant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.user_in_other_tenant(uuid) TO murshid_app;
