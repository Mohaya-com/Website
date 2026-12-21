-- CreateTable
CREATE TABLE "app"."audit_checkpoint" (
    "tenant_id" UUID NOT NULL,
    "through_id" BIGINT NOT NULL,
    "head_hash" BYTEA,
    "checked" BIGINT NOT NULL,
    "first_broken_id" BIGINT,
    "verified_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "audit_checkpoint_pkey" PRIMARY KEY ("tenant_id")
);

-- AddForeignKey
ALTER TABLE "app"."audit_checkpoint" ADD CONSTRAINT "audit_checkpoint_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "app"."tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Hand-written: audit chain checkpoints ───────────────────────────────────
-- The load test (docs/load/phase6-load.md) found the audit viewer re-hashing the tenant's whole
-- chain on every visit: 1.3 s at 250,000 entries, and growing with the log. The nightly job now
-- saves a checkpoint (how far the full check reached, and that entry's hash); the viewer checks
-- the checkpoint still matches its entry and re-hashes only what was written after it.

ALTER TABLE app.audit_checkpoint ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.audit_checkpoint FOR ALL TO murshid_app
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());
-- Read-only for the runtime roles: only app.audit_checkpoint_refresh() writes it, with values it
-- computes itself. Not row-audited: it is the verifier's own bookkeeping, rewritten every night.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON app.audit_checkpoint FROM murshid_app, murshid_platform;

-- Internal: re-hashes one chain from just after p_after_id, expecting p_prev as the first entry's
-- prev_hash. Returns how many entries matched, the first broken one, and where the check stopped
-- (the last good entry and its hash). Dynamic SQL so the tenant filter is an equality the
-- (tenant_id, id) index can serve; IS NOT DISTINCT FROM can't use it.
CREATE FUNCTION app._audit_verify_from(p_tenant uuid, p_after_id bigint, p_prev bytea)
  RETURNS TABLE (checked bigint, first_broken_id bigint, through_id bigint, head_hash bytea)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  DECLARE
    r app.audit_log;
    v_prev bytea := p_prev;
    v_through bigint := p_after_id;
    v_expected bytea;
    v_count bigint := 0;
  BEGIN
    FOR r IN EXECUTE 'SELECT * FROM app.audit_log WHERE '
        || CASE WHEN p_tenant IS NULL THEN 'tenant_id IS NULL' ELSE 'tenant_id = $1' END
        || ' AND id > $2 ORDER BY id' USING p_tenant, p_after_id LOOP
      v_expected := sha256(coalesce(v_prev, '\x'::bytea) || convert_to(app.audit_canonical(
        r.tenant_id, r.occurred_at, r.actor_type, r.actor_id, r.request_id, r.action, r.entity_type, r.entity_id,
        r.before, r.after, r.changed_fields, r.reason, r.metadata, r.ip, r.user_agent), 'UTF8'));
      IF r.prev_hash IS DISTINCT FROM v_prev OR r.hash IS DISTINCT FROM v_expected THEN
        checked := v_count; first_broken_id := r.id; through_id := v_through; head_hash := v_prev;
        RETURN NEXT;
        RETURN;
      END IF;
      v_prev := r.hash;
      v_through := r.id;
      v_count := v_count + 1;
    END LOOP;
    checked := v_count; first_broken_id := NULL; through_id := v_through; head_hash := v_prev;
    RETURN NEXT;
  END $$;
REVOKE ALL ON FUNCTION app._audit_verify_from(uuid, bigint, bytea) FROM PUBLIC;

-- Internal: does a checkpoint's entry still exist with the hash it had? A chain whose newest
-- entries were deleted, or that was re-hashed from an altered entry, fails here even though it
-- verifies on its own.
CREATE FUNCTION app._audit_anchor_holds(p_tenant uuid, p_through_id bigint, p_head bytea) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
    SELECT p_through_id = 0 OR EXISTS (
      SELECT 1 FROM app.audit_log WHERE tenant_id = p_tenant AND id = p_through_id AND hash = p_head)
  $$;
REVOKE ALL ON FUNCTION app._audit_anchor_holds(uuid, bigint, bytea) FROM PUBLIC;

-- The full check, unchanged in what it returns (restore.sh and the tests call it).
CREATE OR REPLACE FUNCTION app.audit_verify() RETURNS TABLE (checked bigint, first_broken_id bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$ SELECT v.checked, v.first_broken_id FROM app._audit_verify_from(app.current_tenant_id(), 0, NULL) v $$;

-- Full check of the current tenant's chain, saved as its checkpoint. The nightly job calls it for
-- every tenant, and an auditor can from the viewer. A chain that no longer holds the previous
-- checkpoint's entry is reported broken at that entry, and the old checkpoint is kept.
CREATE FUNCTION app.audit_checkpoint_refresh()
  RETURNS TABLE (checked bigint, first_broken_id bigint, verified_at timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  #variable_conflict use_column
  DECLARE
    v_tenant uuid := app.current_tenant_id();
    v_at timestamptz := clock_timestamp();
    v_old app.audit_checkpoint;
    v record;
    v_through bigint;
    v_head bytea;
    v_broken bigint;
  BEGIN
    IF v_tenant IS NULL THEN
      RAISE EXCEPTION 'audit_checkpoint_refresh: no tenant context' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO v_old FROM app.audit_checkpoint c WHERE c.tenant_id = v_tenant;
    SELECT * INTO v FROM app._audit_verify_from(v_tenant, 0, NULL);
    v_through := v.through_id; v_head := v.head_hash; v_broken := v.first_broken_id;
    IF v_old.tenant_id IS NOT NULL AND NOT app._audit_anchor_holds(v_tenant, v_old.through_id, v_old.head_hash) THEN
      v_through := v_old.through_id; v_head := v_old.head_hash;
      v_broken := CASE WHEN v_broken IS NULL THEN v_old.through_id ELSE least(v_broken, v_old.through_id) END;
    END IF;
    INSERT INTO app.audit_checkpoint AS c (tenant_id, through_id, head_hash, checked, first_broken_id, verified_at)
      VALUES (v_tenant, v_through, v_head, v.checked, v_broken, v_at)
      ON CONFLICT (tenant_id) DO UPDATE SET through_id = EXCLUDED.through_id, head_hash = EXCLUDED.head_hash,
        checked = EXCLUDED.checked, first_broken_id = EXCLUDED.first_broken_id, verified_at = EXCLUDED.verified_at;
    checked := v.checked; first_broken_id := v_broken; verified_at := v_at;
    RETURN NEXT;
  END $$;
REVOKE ALL ON FUNCTION app.audit_checkpoint_refresh() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.audit_checkpoint_refresh() TO murshid_app;

-- What the audit viewer shows: the last full check, plus a re-hash of the entries written since.
-- With no checkpoint yet (a new tenant before its first night) it checks the whole chain.
CREATE FUNCTION app.audit_verify_recent()
  RETURNS TABLE (full_checked bigint, full_verified_at timestamptz, recent_checked bigint, first_broken_id bigint)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = app, pg_temp
  AS $$
  #variable_conflict use_column
  DECLARE
    v_tenant uuid := app.current_tenant_id();
    c app.audit_checkpoint;
    v record;
  BEGIN
    SELECT * INTO c FROM app.audit_checkpoint cp WHERE cp.tenant_id = v_tenant;
    IF c.tenant_id IS NULL THEN
      SELECT * INTO v FROM app._audit_verify_from(v_tenant, 0, NULL);
      full_checked := NULL; full_verified_at := NULL; recent_checked := v.checked; first_broken_id := v.first_broken_id;
    ELSIF c.first_broken_id IS NOT NULL THEN
      full_checked := c.checked; full_verified_at := c.verified_at; recent_checked := 0; first_broken_id := c.first_broken_id;
    ELSIF NOT app._audit_anchor_holds(v_tenant, c.through_id, c.head_hash) THEN
      full_checked := c.checked; full_verified_at := c.verified_at; recent_checked := 0; first_broken_id := c.through_id;
    ELSE
      SELECT * INTO v FROM app._audit_verify_from(v_tenant, c.through_id, c.head_hash);
      full_checked := c.checked; full_verified_at := c.verified_at; recent_checked := v.checked; first_broken_id := v.first_broken_id;
    END IF;
    RETURN NEXT;
  END $$;
REVOKE ALL ON FUNCTION app.audit_verify_recent() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.audit_verify_recent() TO murshid_app;
