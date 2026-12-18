-- Operations: migration status for the readiness probe (the app role cannot read
-- public._prisma_migrations directly). plpgsql resolves the table when called, so the
-- function can be created in a shadow database that has no migrations table.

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
    (count(*) FILTER (WHERE m.finished_at IS NULL AND m.rolled_back_at IS NULL))::integer
  FROM public._prisma_migrations m;
END
$$;

REVOKE ALL ON FUNCTION app.migration_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.migration_status() TO murshid_app, murshid_platform;
