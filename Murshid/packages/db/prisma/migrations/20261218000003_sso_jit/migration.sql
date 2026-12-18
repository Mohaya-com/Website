-- CreateEnum
CREATE TYPE "app"."AssignmentSource" AS ENUM ('manual', 'sso');

-- AlterTable
ALTER TABLE "app"."role_assignment" ADD COLUMN     "source" "app"."AssignmentSource" NOT NULL DEFAULT 'manual';

-- SSO just-in-time provisioning runs before any tenant context exists: the sign-in only
-- knows the Better Auth provider id. This returns the tenant and mapping for an enabled
-- provider, and nothing else.
CREATE FUNCTION app.sso_provider_tenant(p_provider_id text)
  RETURNS TABLE (tenant_id uuid, group_role_map jsonb, jit_default_role_key text, email_domains text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT c.tenant_id, c.group_role_map, c.jit_default_role_key, c.email_domains
      FROM app.tenant_sso_config c JOIN app.tenant t ON t.id = c.tenant_id
     WHERE c.provider_id = p_provider_id AND c.enabled AND t.status = 'active'
  $$;
REVOKE ALL ON FUNCTION app.sso_provider_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.sso_provider_tenant(text) TO murshid_app;
