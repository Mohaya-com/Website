-- Mohaya Compound — authorization helpers, audit chain, notification helper.
-- Helpers are SECURITY DEFINER so policies can read memberships without recursive RLS.
-- They read roles from the database, never from client-supplied JWT claims.

-- True if the current JWT is an MFA-verified session (AAL2).
create or replace function app.is_aal2()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function app.setting(p_compound uuid, p_key text, p_default jsonb default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.value from public.system_settings s where s.compound_id = p_compound and s.key = p_key),
    p_default)
$$;

-- Active membership of the caller with the given role (profile must be active too).
create or replace function app.has_role(p_compound uuid, p_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.compound_memberships m
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = auth.uid()
      and m.compound_id = p_compound
      and m.role = p_role
      and m.status = 'active'
      and p.status = 'active'
  )
$$;

-- Admins must have completed MFA (AAL2) unless the compound explicitly disables it (local dev only).
create or replace function app.is_admin(p_compound uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role(p_compound, 'ADMIN')
     and (app.is_aal2() or app.setting(p_compound, 'security.require_admin_mfa', 'true'::jsonb) = 'false'::jsonb)
$$;

create or replace function app.is_guard(p_compound uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_role(p_compound, 'SECURITY_GUARD')
$$;

create or replace function app.is_staff(p_compound uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_guard(p_compound) or app.is_admin(p_compound)
$$;

-- Villas the caller lives in (active resident membership, active profile).
create or replace function app.my_villa_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.villa_id
  from public.compound_memberships m
  join public.profiles p on p.id = m.profile_id
  where m.profile_id = auth.uid()
    and m.role = 'RESIDENT'
    and m.status = 'active'
    and p.status = 'active'
$$;

create or replace function app.is_resident_of(p_villa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_villa in (select app.my_villa_ids())
$$;

create or replace function app.is_member(p_compound uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.compound_memberships m
    join public.profiles p on p.id = m.profile_id
    where m.profile_id = auth.uid() and m.compound_id = p_compound
      and m.status = 'active' and p.status = 'active'
  )
$$;

-- Raise a typed application error. The HINT carries a stable machine code for the client.
create or replace function app.fail(p_code text, p_message text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception '%', coalesce(p_message, p_code) using errcode = 'P0001', hint = p_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit log: append-only, SHA-256 hash chain per database.
-- ---------------------------------------------------------------------------
create or replace function app.tg_audit_chain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
begin
  -- Serialize writers so the chain is linear.
  perform pg_advisory_xact_lock(hashtext('mohaya.audit_chain'));
  select a.row_hash into v_prev from public.audit_logs a order by a.seq desc limit 1;
  new.created_at := now();
  new.prev_hash := v_prev;
  new.row_hash := encode(extensions.digest(
    coalesce(v_prev, '') || '|' || coalesce(new.compound_id::text, '') || '|' || coalesce(new.actor_id::text, '') || '|' ||
    new.action || '|' || new.entity_type || '|' || coalesce(new.entity_id::text, '') || '|' ||
    new.details::text || '|' || extract(epoch from new.created_at)::text, 'sha256'), 'hex');
  return new;
end;
$$;

create trigger audit_chain before insert on public.audit_logs
  for each row execute function app.tg_audit_chain();

create or replace function app.tg_audit_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = 'P0001', hint = 'AUDIT_IMMUTABLE';
end;
$$;

create trigger audit_no_update before update or delete on public.audit_logs
  for each row execute function app.tg_audit_immutable();
create trigger audit_no_truncate before truncate on public.audit_logs
  for each statement execute function app.tg_audit_immutable();

create or replace function app.audit(
  p_compound uuid, p_action text, p_entity_type text, p_entity_id uuid, p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (compound_id, actor_id, action, entity_type, entity_id, details, row_hash)
  values (p_compound, auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb), '')
$$;

-- Verifies the hash chain; returns the first broken seq or null if intact.
create or replace function public.verify_audit_chain()
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_prev text := null;
  v_calc text;
begin
  for r in select * from public.audit_logs order by seq loop
    v_calc := encode(extensions.digest(
      coalesce(v_prev, '') || '|' || coalesce(r.compound_id::text, '') || '|' || coalesce(r.actor_id::text, '') || '|' ||
      r.action || '|' || r.entity_type || '|' || coalesce(r.entity_id::text, '') || '|' ||
      r.details::text || '|' || extract(epoch from r.created_at)::text, 'sha256'), 'hex');
    if r.prev_hash is distinct from v_prev or r.row_hash <> v_calc then
      return r.seq;
    end if;
    v_prev := r.row_hash;
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications: persistent in-app row + push outbox row, deduplicated.
-- ---------------------------------------------------------------------------
create or replace function app.notify(
  p_compound uuid,
  p_recipient uuid,
  p_event public.notification_event,
  p_params jsonb,
  p_link text,
  p_dedupe_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.notifications (compound_id, recipient_id, event, params, link, dedupe_key)
  values (p_compound, p_recipient, p_event, coalesce(p_params, '{}'::jsonb), p_link, p_dedupe_key)
  on conflict (recipient_id, dedupe_key) do nothing
  returning id into v_id;

  if v_id is not null then
    insert into public.notification_outbox (notification_id, recipient_id) values (v_id, p_recipient);
  end if;
  return v_id;
end;
$$;

-- Notify every active member with a role in a compound (e.g. all guards).
create or replace function app.notify_role(
  p_compound uuid,
  p_role public.app_role,
  p_event public.notification_event,
  p_params jsonb,
  p_link text,
  p_dedupe_key text
)
returns void
language sql
security definer
set search_path = ''
as $$
  select app.notify(p_compound, m.profile_id, p_event, p_params, p_link, p_dedupe_key)
  from public.compound_memberships m
  join public.profiles p on p.id = m.profile_id
  where m.compound_id = p_compound and m.role = p_role and m.status = 'active' and p.status = 'active'
$$;

-- Notify all active residents of a villa.
create or replace function app.notify_villa(
  p_villa uuid,
  p_event public.notification_event,
  p_params jsonb,
  p_link text,
  p_dedupe_key text
)
returns void
language sql
security definer
set search_path = ''
as $$
  select app.notify(m.compound_id, m.profile_id, p_event, p_params, p_link, p_dedupe_key)
  from public.compound_memberships m
  join public.profiles p on p.id = m.profile_id
  where m.villa_id = p_villa and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active'
$$;

revoke all on all functions in schema app from public;
grant execute on function app.is_aal2(), app.setting(uuid, text, jsonb), app.has_role(uuid, public.app_role),
  app.is_admin(uuid), app.is_guard(uuid), app.is_staff(uuid), app.my_villa_ids(), app.is_resident_of(uuid),
  app.is_member(uuid)
  to authenticated, service_role;
