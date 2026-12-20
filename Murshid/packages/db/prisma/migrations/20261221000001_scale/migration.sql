-- CreateEnum
CREATE TYPE "app"."IntegrationKind" AS ENUM ('servicenow', 'jira_sm', 'teams_webhook', 'microsoft_graph');

-- AlterTable
ALTER TABLE "app"."sync_run" ADD COLUMN     "connection_id" UUID,
ADD COLUMN     "error" TEXT,
ADD COLUMN     "since" TIMESTAMPTZ(6),
ADD COLUMN     "trigger" TEXT NOT NULL DEFAULT 'schedule',
ADD COLUMN     "triggered_by_id" UUID;

-- AlterTable
ALTER TABLE "app"."external_record_ref" ADD COLUMN     "external_key" TEXT,
ADD COLUMN     "url" TEXT;

-- AlterTable
ALTER TABLE "app"."tenant_membership" ADD COLUMN     "scim_external_id" TEXT;

-- CreateTable
CREATE TABLE "app"."integration_connection" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "kind" "app"."IntegrationKind" NOT NULL,
    "name" TEXT NOT NULL,
    "base_url" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "secret" JSONB,
    "secret_key_id" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_test_at" TIMESTAMPTZ(6),
    "last_test_ok" BOOLEAN,
    "last_test_message" TEXT,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_connection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."calendar_event_link" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "mailbox" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "calendar_event_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app"."benchmark_participation" (
    "tenant_id" UUID NOT NULL,
    "segment" TEXT NOT NULL DEFAULT 'all',
    "opted_in_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opted_in_by_id" UUID,

    CONSTRAINT "benchmark_participation_pkey" PRIMARY KEY ("tenant_id")
);

-- CreateTable
CREATE TABLE "app"."scim_token" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "scim_token_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "integration_connection_tenant_id_kind_key" ON "app"."integration_connection"("tenant_id", "kind");

-- CreateIndex
CREATE INDEX "calendar_event_link_tenant_id_source_type_source_id_idx" ON "app"."calendar_event_link"("tenant_id", "source_type", "source_id");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_link_connection_id_source_type_source_id_mai_key" ON "app"."calendar_event_link"("connection_id", "source_type", "source_id", "mailbox");

-- CreateIndex
CREATE UNIQUE INDEX "scim_token_token_hash_key" ON "app"."scim_token"("token_hash");

-- CreateIndex
CREATE INDEX "scim_token_tenant_id_idx" ON "app"."scim_token"("tenant_id");

-- AddForeignKey
ALTER TABLE "app"."sync_run" ADD CONSTRAINT "sync_run_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "app"."integration_connection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app"."calendar_event_link" ADD CONSTRAINT "calendar_event_link_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "app"."integration_connection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Hand-written: keys, row-level security, audit and functions (Phase 6) ──────

ALTER TABLE "app"."benchmark_participation" ADD CONSTRAINT "benchmark_participation_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "app"."tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One SCIM identity per person in a tenant (partial: most memberships are not provisioned).
CREATE UNIQUE INDEX "tenant_membership_scim_external_id_key" ON "app"."tenant_membership"("tenant_id", "scim_external_id")
  WHERE "scim_external_id" IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['integration_connection', 'calendar_event_link', 'benchmark_participation', 'scim_token'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- Not row-audited: calendar_event_link (sync bookkeeping, rewritten whenever an event changes).
-- Secrets and token hashes never reach the audit log.
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.integration_connection
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('secret');
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.benchmark_participation
  FOR EACH ROW EXECUTE FUNCTION app.audit_row();
CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.scim_token
  FOR EACH ROW EXECUTE FUNCTION app.audit_row('token_hash');

-- ─── Benchmarking (PLAN 6.1, ADR 0026) ───────────────────────────────────────
-- Peer comparison across tenants, so it runs as the owner (SECURITY DEFINER) and returns only
-- aggregates: the 25th, 50th and 75th percentiles of each domain's and the framework's latest
-- maturity level, rounded to one decimal, and only where at least five OTHER participating banks
-- have a level. A tenant sees nothing unless it takes part itself. Called without a tenant (the
-- platform role), it aggregates every participant under the same minimum.

CREATE FUNCTION app.benchmark_cohort(p_framework_id uuid, p_segment text DEFAULT 'all')
  RETURNS TABLE (scope text, scope_id uuid, peers integer, p25 numeric, median numeric, p75 numeric)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE
    v_tenant uuid := app.current_tenant_id();
    v_min constant integer := 5;
  BEGIN
    IF v_tenant IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.benchmark_participation b WHERE b.tenant_id = v_tenant) THEN
      RETURN;
    END IF;
    RETURN QUERY
    WITH peer AS (
      SELECT b.tenant_id FROM app.benchmark_participation b JOIN app.tenant t ON t.id = b.tenant_id
       WHERE t.status = 'active'
         AND b.tenant_id IS DISTINCT FROM v_tenant
         AND (coalesce(p_segment, 'all') = 'all' OR b.segment = p_segment)
         -- Only banks that still assess themselves: a framework level within the last 180 days.
         AND EXISTS (SELECT 1 FROM app.maturity_snapshot s
                      WHERE s.tenant_id = b.tenant_id AND s.framework_id = p_framework_id
                        AND s.scope = 'framework' AND s.source <> 'simulation'
                      AND s.taken_at > now() - interval '180 days')
    ),
    latest AS (
      SELECT DISTINCT ON (s.tenant_id, s.scope, s.scope_id) s.scope::text AS scope, s.scope_id, s.level
        FROM app.maturity_snapshot s JOIN peer p ON p.tenant_id = s.tenant_id
       WHERE s.framework_id = p_framework_id AND s.scope IN ('framework', 'domain') AND s.source <> 'simulation'
       ORDER BY s.tenant_id, s.scope, s.scope_id, s.taken_at DESC
    )
    SELECT l.scope, l.scope_id, count(*)::integer,
           round(percentile_cont(0.25) WITHIN GROUP (ORDER BY l.level)::numeric, 1),
           round(percentile_cont(0.5) WITHIN GROUP (ORDER BY l.level)::numeric, 1),
           round(percentile_cont(0.75) WITHIN GROUP (ORDER BY l.level)::numeric, 1)
      FROM latest l
     WHERE l.level IS NOT NULL
     GROUP BY l.scope, l.scope_id
    HAVING count(*) >= v_min;
  END $$;

-- How many other banks take part (with a recent level for the framework): shown while the cohort
-- is still too small, so a bank knows how far it is from a comparison. A count reveals no levels.
CREATE FUNCTION app.benchmark_peer_count(p_framework_id uuid, p_segment text DEFAULT 'all')
  RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT count(*)::integer FROM app.benchmark_participation b JOIN app.tenant t ON t.id = b.tenant_id
     WHERE t.status = 'active'
       AND b.tenant_id IS DISTINCT FROM app.current_tenant_id()
       AND (coalesce(p_segment, 'all') = 'all' OR b.segment = p_segment)
       AND EXISTS (SELECT 1 FROM app.maturity_snapshot s
                    WHERE s.tenant_id = b.tenant_id AND s.framework_id = p_framework_id
                      AND s.scope = 'framework' AND s.source <> 'simulation'
                      AND s.taken_at > now() - interval '180 days')
  $$;

REVOKE ALL ON FUNCTION app.benchmark_cohort(uuid, text), app.benchmark_peer_count(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.benchmark_cohort(uuid, text), app.benchmark_peer_count(uuid, text)
  TO murshid_app, murshid_platform;

-- ─── SCIM provisioning (PLAN 6.4) ────────────────────────────────────────────
-- A SCIM request carries only a bearer token, so the tenant is found from the token's hash
-- before any tenant context exists. Revoked tokens and inactive tenants find nothing.
CREATE FUNCTION app.scim_token_lookup(p_hash text)
  RETURNS TABLE (token_id uuid, tenant_id uuid)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    UPDATE app.scim_token k SET last_used_at = now()
      FROM app.tenant t
     WHERE k.token_hash = p_hash AND k.revoked_at IS NULL
       AND t.id = k.tenant_id AND t.status = 'active'
    RETURNING k.id, k.tenant_id
  $$;
REVOKE ALL ON FUNCTION app.scim_token_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.scim_token_lookup(text) TO murshid_app;
