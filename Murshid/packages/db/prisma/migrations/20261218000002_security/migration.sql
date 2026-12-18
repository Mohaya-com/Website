-- Security foundation: grants, row-level security, audit log, outbox and platform functions.
-- Hand-written (Prisma does not model these). See docs/ARCHITECTURE.md §5 and §18.
--
-- Roles are created by `pnpm db:bootstrap` (cluster-level objects need a superuser):
--   murshid_owner     owns every table and the SECURITY DEFINER functions below; runs migrations
--   murshid_app       the running app; every tenant table is filtered by RLS for this role
--   murshid_platform  global reference content (tenant_id IS NULL) and tenant lifecycle
--
-- RLS is ENABLED (not FORCED): the owner role bypasses it, which is what lets the few
-- SECURITY DEFINER functions here work across tenants. The owner role is never used by the app.
-- The pgvector extension is not a trusted extension, so `pnpm db:bootstrap` (superuser) creates it.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ─── Request context ─────────────────────────────────────────────────────────
-- Set per transaction by withTenant() with set_config(..., true). After a transaction ends
-- the settings read as '' (not NULL), hence nullif.

CREATE FUNCTION app.current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE FUNCTION app.current_user_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- ─── Grants ──────────────────────────────────────────────────────────────────

GRANT USAGE ON SCHEMA app, auth TO murshid_app, murshid_platform;
GRANT USAGE ON SCHEMA public TO murshid_app, murshid_platform;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth TO murshid_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO murshid_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO murshid_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON app.audit_log FROM murshid_app;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON app.platform_admin FROM murshid_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  app.role, app.skill, app.framework, app.framework_domain, app.control, app.control_requirement,
  app.control_mapping, app.maturity_model, app.maturity_level, app.maturity_criterion, app.framework_import
  TO murshid_platform;
GRANT SELECT ON app.tenant, app.platform_admin TO murshid_platform;

-- Tables added by later migrations get the same grants (RLS is still added per table;
-- the catalogue test fails when a tenant table has no policy).
ALTER DEFAULT PRIVILEGES FOR ROLE murshid_owner IN SCHEMA app
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO murshid_app;
ALTER DEFAULT PRIVILEGES FOR ROLE murshid_owner IN SCHEMA app
  GRANT USAGE, SELECT ON SEQUENCES TO murshid_app;
ALTER DEFAULT PRIVILEGES FOR ROLE murshid_owner IN SCHEMA auth
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO murshid_app;
ALTER DEFAULT PRIVILEGES FOR ROLE murshid_owner IN SCHEMA app
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ─── Row-level security ──────────────────────────────────────────────────────

-- Tenant-only tables: every row belongs to exactly one tenant.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'department', 'role_assignment', 'user_group', 'group_member', 'user_profile', 'profile_skill',
    'certification', 'tenant_sso_config', 'break_glass_grant', 'notification', 'outbox_event'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
END $$;

-- Tables that also hold global reference rows (tenant_id IS NULL), readable by every tenant
-- and writable only by the platform role.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'role', 'skill', 'framework', 'framework_domain', 'control', 'control_requirement', 'control_mapping',
    'maturity_model', 'maturity_level', 'maturity_criterion', 'framework_import'
  ] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY global_read ON app.%I FOR SELECT TO murshid_app
         USING (tenant_id IS NULL OR tenant_id = app.current_tenant_id())', t);
    EXECUTE format(
      'CREATE POLICY tenant_write ON app.%I FOR ALL TO murshid_app
         USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
    EXECUTE format(
      'CREATE POLICY platform_global ON app.%I FOR ALL TO murshid_platform
         USING (tenant_id IS NULL) WITH CHECK (tenant_id IS NULL)', t);
  END LOOP;
END $$;

-- Memberships: a tenant sees its own; a signed-in user also sees their own memberships in
-- other tenants (needed to list the tenants they can switch to).
ALTER TABLE app.tenant_membership ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.tenant_membership FOR ALL TO murshid_app
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY own_memberships ON app.tenant_membership FOR SELECT TO murshid_app
  USING (user_id = app.current_user_id());

-- Tenants: readable when current or when the user is an active member; updatable when current.
-- Creation and deletion only through app.platform_create_tenant().
ALTER TABLE app.tenant ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON app.tenant FOR SELECT TO murshid_app
  USING (
    id = app.current_tenant_id()
    OR id IN (SELECT m.tenant_id FROM app.tenant_membership m
              WHERE m.user_id = app.current_user_id() AND m.status = 'active')
  );
CREATE POLICY tenant_update ON app.tenant FOR UPDATE TO murshid_app
  USING (id = app.current_tenant_id()) WITH CHECK (id = app.current_tenant_id());
CREATE POLICY platform_read ON app.tenant FOR SELECT TO murshid_platform USING (true);

-- Audit log: a tenant reads its own chain. No INSERT/UPDATE/DELETE grant; rows come from
-- app.audit_event() and the row triggers.
ALTER TABLE app.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read ON app.audit_log FOR SELECT TO murshid_app
  USING (tenant_id = app.current_tenant_id());

-- ─── Audit log: hash chain ───────────────────────────────────────────────────

CREATE FUNCTION app.audit_canonical(
  p_tenant_id uuid, p_occurred_at timestamptz, p_actor_type text, p_actor_id uuid, p_request_id text,
  p_action text, p_entity_type text, p_entity_id text, p_before jsonb, p_after jsonb,
  p_changed text[], p_reason text, p_metadata jsonb, p_ip inet, p_user_agent text
) RETURNS text
  LANGUAGE sql STABLE
  AS $$
    SELECT concat_ws(chr(31),
      coalesce(p_tenant_id::text, ''),
      to_char(p_occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
      p_actor_type, coalesce(p_actor_id::text, ''), coalesce(p_request_id, ''), p_action,
      coalesce(p_entity_type, ''), coalesce(p_entity_id, ''),
      coalesce(p_before::text, ''), coalesce(p_after::text, ''),
      coalesce(array_to_string(p_changed, ','), ''), coalesce(p_reason, ''), coalesce(p_metadata::text, ''),
      coalesce(host(p_ip), ''), coalesce(p_user_agent, ''))
  $$;

-- Internal writer: appends one row to the tenant's chain. Holds a per-tenant advisory lock until
-- the transaction ends, so chain order equals commit order.
CREATE FUNCTION app._audit_insert(
  p_tenant_id uuid, p_action text, p_entity_type text, p_entity_id text,
  p_before jsonb, p_after jsonb, p_changed text[], p_reason text, p_metadata jsonb
) RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE
    v_at timestamptz := clock_timestamp();
    v_actor_type text := coalesce(nullif(current_setting('app.actor_type', true), ''), 'system');
    v_actor_id uuid := nullif(current_setting('app.user_id', true), '')::uuid;
    v_request_id text := nullif(current_setting('app.request_id', true), '');
    v_reason text := coalesce(p_reason, nullif(current_setting('app.audit_reason', true), ''));
    v_ip inet := nullif(current_setting('app.client_ip', true), '')::inet;
    v_ua text := nullif(current_setting('app.user_agent', true), '');
    v_prev bytea;
    v_hash bytea;
    v_id bigint;
  BEGIN
    PERFORM pg_advisory_xact_lock(7300, hashtext(coalesce(p_tenant_id::text, 'platform')));
    SELECT hash INTO v_prev FROM app.audit_log
      WHERE tenant_id IS NOT DISTINCT FROM p_tenant_id ORDER BY id DESC LIMIT 1;
    v_hash := sha256(coalesce(v_prev, '\x'::bytea) || convert_to(app.audit_canonical(
      p_tenant_id, v_at, v_actor_type, v_actor_id, v_request_id, p_action, p_entity_type, p_entity_id,
      p_before, p_after, p_changed, v_reason, p_metadata, v_ip, v_ua), 'UTF8'));
    INSERT INTO app.audit_log (tenant_id, occurred_at, actor_type, actor_id, request_id, action, entity_type,
      entity_id, before, after, changed_fields, reason, metadata, ip, user_agent, prev_hash, hash)
    VALUES (p_tenant_id, v_at, v_actor_type, v_actor_id, v_request_id, p_action, p_entity_type,
      p_entity_id, p_before, p_after, coalesce(p_changed, '{}'), v_reason, p_metadata, v_ip, v_ua, v_prev, v_hash)
    RETURNING id INTO v_id;
    RETURN v_id;
  END $$;
REVOKE ALL ON FUNCTION app._audit_insert(uuid, text, text, text, jsonb, jsonb, text[], text, jsonb) FROM PUBLIC;

-- Service-level events (sign-in, export, AI suggestion shown...). The tenant must be the
-- caller's current tenant (or NULL for platform-level events with no tenant context).
CREATE FUNCTION app.audit_event(
  p_tenant_id uuid, p_action text, p_entity_type text, p_entity_id text, p_metadata jsonb, p_reason text DEFAULT NULL
) RETURNS bigint
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  BEGIN
    IF p_tenant_id IS DISTINCT FROM app.current_tenant_id() THEN
      RAISE EXCEPTION 'audit_event: tenant does not match the current tenant context'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN app._audit_insert(p_tenant_id, p_action, p_entity_type, p_entity_id, NULL, NULL, NULL, p_reason, p_metadata);
  END $$;
REVOKE ALL ON FUNCTION app.audit_event(uuid, text, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.audit_event(uuid, text, text, text, jsonb, text) TO murshid_app, murshid_platform;

-- Row trigger: every INSERT/UPDATE/DELETE on an audited table. TG_ARGV lists columns to redact.
CREATE FUNCTION app.audit_row() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE
    v_old jsonb;
    v_new jsonb;
    v_rec jsonb;
    v_changed text[];
    v_tenant uuid;
    v_entity_id text;
    -- TG_ARGV is NULL (not empty) when the trigger has no arguments.
    v_redact text[] := coalesce(TG_ARGV, '{}'::text[]);
  BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN v_old := to_jsonb(OLD) - v_redact; END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN v_new := to_jsonb(NEW) - v_redact; END IF;
    IF TG_OP = 'UPDATE' THEN
      SELECT array_agg(n.key ORDER BY n.key) INTO v_changed
        FROM jsonb_each(v_new) n
        WHERE n.key NOT IN ('updated_at') AND (v_old -> n.key) IS DISTINCT FROM n.value;
      IF v_changed IS NULL THEN RETURN NEW; END IF;
    END IF;
    v_rec := coalesce(v_new, v_old);
    v_tenant := CASE WHEN TG_TABLE_NAME = 'tenant' THEN (v_rec ->> 'id')::uuid ELSE (v_rec ->> 'tenant_id')::uuid END;
    v_entity_id := coalesce(v_rec ->> 'id',
      (SELECT string_agg(e.value, ':' ORDER BY e.key) FROM jsonb_each_text(v_rec) e
        WHERE e.key LIKE '%\_id' AND e.key <> 'tenant_id'));
    PERFORM app._audit_insert(v_tenant, TG_TABLE_NAME || '.' || lower(TG_OP), TG_TABLE_NAME, v_entity_id,
      v_old, v_new, v_changed, NULL, NULL);
    RETURN coalesce(NEW, OLD);
  END $$;

-- Audited tables. High-volume plumbing (outbox, notifications) and the log itself are excluded.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenant', 'platform_admin', 'tenant_membership', 'department', 'role', 'role_assignment', 'user_group',
    'group_member', 'skill', 'user_profile', 'profile_skill', 'certification', 'tenant_sso_config',
    'break_glass_grant', 'framework', 'framework_domain', 'control', 'control_requirement', 'control_mapping',
    'maturity_model', 'maturity_level', 'maturity_criterion', 'framework_import'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON app.%I
         FOR EACH ROW EXECUTE FUNCTION app.audit_row()', t);
  END LOOP;
END $$;

-- Append-only enforcement.
CREATE FUNCTION app.audit_log_immutable() RETURNS trigger
  LANGUAGE plpgsql
  AS $$ BEGIN RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = 'insufficient_privilege'; END $$;
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON app.audit_log
  FOR EACH ROW EXECUTE FUNCTION app.audit_log_immutable();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON app.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION app.audit_log_immutable();

-- Verifies the current tenant's chain (or the platform chain when no tenant is set).
CREATE FUNCTION app.audit_verify() RETURNS TABLE (checked bigint, first_broken_id bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE
    r app.audit_log;
    v_tenant uuid := app.current_tenant_id();
    v_prev bytea;
    v_expected bytea;
    v_count bigint := 0;
  BEGIN
    FOR r IN SELECT * FROM app.audit_log WHERE tenant_id IS NOT DISTINCT FROM v_tenant ORDER BY id LOOP
      v_expected := sha256(coalesce(v_prev, '\x'::bytea) || convert_to(app.audit_canonical(
        r.tenant_id, r.occurred_at, r.actor_type, r.actor_id, r.request_id, r.action, r.entity_type, r.entity_id,
        r.before, r.after, r.changed_fields, r.reason, r.metadata, r.ip, r.user_agent), 'UTF8'));
      IF r.prev_hash IS DISTINCT FROM v_prev OR r.hash IS DISTINCT FROM v_expected THEN
        checked := v_count;
        first_broken_id := r.id;
        RETURN NEXT;
        RETURN;
      END IF;
      v_prev := r.hash;
      v_count := v_count + 1;
    END LOOP;
    checked := v_count;
    first_broken_id := NULL;
    RETURN NEXT;
  END $$;
REVOKE ALL ON FUNCTION app.audit_verify() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.audit_verify() TO murshid_app, murshid_platform;

-- ─── Outbox relay (worker, no tenant context) ────────────────────────────────

CREATE FUNCTION app.outbox_claim(p_limit integer, p_lease_seconds integer DEFAULT 300)
  RETURNS SETOF app.outbox_event
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    UPDATE app.outbox_event e SET claimed_at = now(), attempts = e.attempts + 1
     WHERE e.id IN (
       SELECT o.id FROM app.outbox_event o
        WHERE o.processed_at IS NULL AND o.available_at <= now()
          AND (o.claimed_at IS NULL OR o.claimed_at < now() - make_interval(secs => p_lease_seconds))
        ORDER BY o.created_at
        LIMIT p_limit
        FOR UPDATE SKIP LOCKED)
    RETURNING e.*
  $$;

CREATE FUNCTION app.outbox_complete(p_ids uuid[]) RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$ UPDATE app.outbox_event SET processed_at = now(), last_error = NULL WHERE id = ANY (p_ids) $$;

CREATE FUNCTION app.outbox_fail(p_id uuid, p_error text, p_retry_seconds integer) RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    UPDATE app.outbox_event
       SET claimed_at = NULL, last_error = left(p_error, 2000),
           available_at = now() + make_interval(secs => p_retry_seconds)
     WHERE id = p_id
  $$;

REVOKE ALL ON FUNCTION app.outbox_claim(integer, integer), app.outbox_complete(uuid[]),
  app.outbox_fail(uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.outbox_claim(integer, integer), app.outbox_complete(uuid[]),
  app.outbox_fail(uuid, text, integer) TO murshid_app;

-- ─── System and platform functions ───────────────────────────────────────────

-- Active tenant ids, for per-tenant background jobs (each job then sets its own tenant context).
CREATE FUNCTION app.system_active_tenant_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$ SELECT id FROM app.tenant WHERE status = 'active' ORDER BY created_at $$;
REVOKE ALL ON FUNCTION app.system_active_tenant_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.system_active_tenant_ids() TO murshid_app, murshid_platform;

-- Whether a user is a platform administrator (read before any tenant context exists).
CREATE FUNCTION app.is_platform_admin(p_user_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$ SELECT EXISTS (SELECT 1 FROM app.platform_admin WHERE user_id = p_user_id) $$;
REVOKE ALL ON FUNCTION app.is_platform_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.is_platform_admin(uuid) TO murshid_app, murshid_platform;

-- Active break-glass grant for (platform user, tenant), if any.
CREATE FUNCTION app.active_break_glass(p_user_id uuid, p_tenant_id uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT g.id FROM app.break_glass_grant g
     WHERE g.platform_user_id = p_user_id AND g.tenant_id = p_tenant_id
       AND g.revoked_at IS NULL AND now() BETWEEN g.starts_at AND g.expires_at
     ORDER BY g.expires_at DESC LIMIT 1
  $$;
REVOKE ALL ON FUNCTION app.active_break_glass(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.active_break_glass(uuid, uuid) TO murshid_app;

-- Tenant list for platform administrators: metadata only, no tenant business data.
CREATE FUNCTION app.platform_list_tenants()
  RETURNS TABLE (id uuid, slug text, name jsonb, status app."TenantStatus", created_at timestamptz, member_count bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT t.id, t.slug, t.name, t.status, t.created_at,
           (SELECT count(*) FROM app.tenant_membership m WHERE m.tenant_id = t.id AND m.status = 'active')
      FROM app.tenant t ORDER BY t.created_at
  $$;
REVOKE ALL ON FUNCTION app.platform_list_tenants() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_list_tenants() TO murshid_platform;

-- Platform administrators open a time-limited, audited break-glass grant on a tenant.
-- The caller is the authenticated user in the transaction context (app.user_id).
CREATE FUNCTION app.platform_open_break_glass(p_id uuid, p_tenant_id uuid, p_reason text, p_minutes integer)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE v_user uuid := app.current_user_id();
  BEGIN
    IF v_user IS NULL OR NOT app.is_platform_admin(v_user) THEN
      RAISE EXCEPTION 'not a platform administrator' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF length(trim(coalesce(p_reason, ''))) < 10 THEN
      RAISE EXCEPTION 'a reason of at least 10 characters is required' USING ERRCODE = 'check_violation';
    END IF;
    IF p_minutes NOT BETWEEN 5 AND 240 THEN
      RAISE EXCEPTION 'grant duration must be between 5 and 240 minutes' USING ERRCODE = 'check_violation';
    END IF;
    PERFORM set_config('app.actor_type', 'platform', true);
    INSERT INTO app.break_glass_grant (id, tenant_id, platform_user_id, reason, starts_at, expires_at)
      VALUES (p_id, p_tenant_id, v_user, p_reason, now(), now() + make_interval(mins => p_minutes));
    RETURN p_id;
  END $$;
REVOKE ALL ON FUNCTION app.platform_open_break_glass(uuid, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_open_break_glass(uuid, uuid, text, integer) TO murshid_app;

-- Creates a tenant. Used by the platform CLI and seed; membership of the first admin is added
-- afterwards inside that tenant's context.
CREATE FUNCTION app.platform_create_tenant(p_id uuid, p_slug text, p_name jsonb, p_settings jsonb)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  BEGIN
    INSERT INTO app.tenant (id, slug, name, settings) VALUES (p_id, p_slug, p_name, coalesce(p_settings, '{}'));
    RETURN p_id;
  END $$;
REVOKE ALL ON FUNCTION app.platform_create_tenant(uuid, text, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.platform_create_tenant(uuid, text, jsonb, jsonb) TO murshid_platform;
