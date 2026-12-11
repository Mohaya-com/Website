-- Admin management: villas, residents, registration approval center, staff accounts, settings.
-- Admin-only (app.is_admin: ADMIN role + MFA). Identity numbers never leave the database: only last 4 digits.

-- ---------------------------------------------------------------------------
-- Villas
-- ---------------------------------------------------------------------------
create or replace function app.villa_rows(p_compound uuid)
returns table (id uuid, number text, is_active boolean, resident_name text, resident_status public.account_status,
               pending_request boolean, visits_30d integer)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.number, v.is_active, r.full_name, r.status,
         exists (select 1 from public.resident_registration_requests q where q.villa_id = v.id and q.status = 'pending'),
         (select count(*)::integer from public.access_visits a where a.villa_id = v.id and a.checked_in_at >= now() - interval '30 days')
  from public.villas v
  left join lateral (
    select p.full_name, p.status from public.compound_memberships m join public.profiles p on p.id = m.profile_id
    where m.villa_id = v.id and m.role = 'RESIDENT' and m.is_primary and m.status = 'active' limit 1) r on true
  where v.compound_id = p_compound
$$;

create or replace function public.admin_villas(
  p_compound uuid, p_filter text default null, p_search text default null, p_limit integer default 30, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  q text := upper(nullif(btrim(coalesce(p_search, '')), ''));
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_filter is not null and p_filter not in ('occupied', 'vacant', 'pending', 'inactive') then perform app.fail('INVALID_FILTER'); end if;
  with base as (
    select x.*, case when not x.is_active then 'inactive' when x.resident_name is not null then 'occupied'
                     when x.pending_request then 'pending' else 'vacant' end state
    from app.villa_rows(p_compound) x),
  f as (
    select * from base
    where (p_filter is null or state = p_filter or (p_filter = 'vacant' and state = 'pending'))
      and (q is null or number = q or number like replace(replace(q, '%', ''), '_', '') || '%'
           or upper(resident_name) like '%' || replace(replace(q, '%', ''), '_', '') || '%'))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'counts', (select jsonb_build_object(
        'all', count(*),
        'occupied', count(*) filter (where state = 'occupied'),
        'vacant', count(*) filter (where state in ('vacant', 'pending')),
        'pending', count(*) filter (where state = 'pending'),
        'inactive', count(*) filter (where state = 'inactive')) from base),
    'items', coalesce((select jsonb_agg(to_jsonb(p) - 'state' - 'sort_n' order by p.sort_n nulls last, p.number) from (
        select f.*, case when f.number ~ '^[0-9]{1,9}$' then f.number::integer end sort_n from f
        order by sort_n nulls last, number
        limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb))
  into v;
  return v;
end;
$$;

create or replace function public.add_villas(p_compound uuid, p_numbers text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean text[];
  v_added text[];
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  select array_agg(distinct upper(btrim(n))) into v_clean from unnest(p_numbers) n where btrim(n) <> '';
  if v_clean is null or cardinality(v_clean) > 200
     or exists (select 1 from unnest(v_clean) n where n !~ '^[0-9A-Z-]{1,10}$') then
    perform app.fail('INVALID_VILLA_NUMBERS');
  end if;
  with ins as (
    insert into public.villas (compound_id, number) select p_compound, n from unnest(v_clean) n
    on conflict (compound_id, number) do nothing returning number)
  select coalesce(array_agg(number), '{}') into v_added from ins;
  perform app.audit(p_compound, 'villa.added', 'villa', null, jsonb_build_object('count', cardinality(v_added)));
  return jsonb_build_object('added', cardinality(v_added),
    'skipped', to_jsonb(array(select n from unnest(v_clean) n where n <> all(v_added) order by n)));
end;
$$;

create or replace function public.set_villa_active(p_villa_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.villas;
begin
  select * into v from public.villas where id = p_villa_id for update;
  if v.id is null then perform app.fail('NOT_FOUND'); end if;
  if not app.is_admin(v.compound_id) then perform app.fail('FORBIDDEN'); end if;
  if not p_active and (
       exists (select 1 from public.compound_memberships m where m.villa_id = v.id and m.role = 'RESIDENT' and m.status = 'active')
    or exists (select 1 from public.resident_registration_requests r where r.villa_id = v.id and r.status = 'pending')) then
    perform app.fail('VILLA_HAS_RESIDENT');
  end if;
  update public.villas set is_active = p_active where id = v.id;
  perform app.audit(v.compound_id, case when p_active then 'villa.activated' else 'villa.deactivated' end, 'villa', v.id,
                    jsonb_build_object('villa', v.number));
end;
$$;

-- ---------------------------------------------------------------------------
-- Residents
-- ---------------------------------------------------------------------------
create or replace function public.admin_residents(
  p_compound uuid, p_status public.account_status default null, p_search text default null,
  p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  q text := nullif(btrim(coalesce(p_search, '')), '');
  qs text;
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_status is not null and p_status not in ('active', 'suspended') then perform app.fail('INVALID_FILTER'); end if;
  qs := replace(replace(q, '%', ''), '_', '');
  with f as (
    select p.id profile_id, p.full_name, vl.number villa_number, p.mobile, p.national_id_last4 id_last4,
           p.status, p.status_reason, m.created_at since
    from public.compound_memberships m
    join public.profiles p on p.id = m.profile_id
    join public.villas vl on vl.id = m.villa_id
    where m.compound_id = p_compound and m.role = 'RESIDENT' and m.status = 'active'
      and p.status in ('active', 'suspended')
      and (p_status is null or p.status = p_status)
      and (q is null or vl.number = upper(q) or p.full_name ilike '%' || qs || '%'
           or (length(regexp_replace(q, '\D', '', 'g')) >= 4 and p.mobile like '%' || right(regexp_replace(q, '\D', '', 'g'), 9) || '%')))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'items', coalesce((select jsonb_agg(to_jsonb(x) - 'sort_n' order by x.sort_n nulls last, x.villa_number) from (
        select f.*, case when f.villa_number ~ '^[0-9]{1,9}$' then f.villa_number::integer end sort_n from f
        order by sort_n nulls last, villa_number
        limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb))
  into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Registration approval center
-- ---------------------------------------------------------------------------
create or replace function public.admin_registrations(
  p_compound uuid, p_status public.registration_status default 'pending', p_limit integer default 20, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  with f as (
    select r.id, r.full_name, vl.number villa_number, r.mobile, p.national_id_last4 id_last4, r.submitted_at, r.status,
           r.reviewed_at, rv.full_name reviewer_name, r.review_note,
           exists (select 1 from public.compound_memberships m where m.villa_id = r.villa_id and m.role = 'RESIDENT'
                   and m.is_primary and m.status = 'active') villa_taken
    from public.resident_registration_requests r
    join public.villas vl on vl.id = r.villa_id
    join public.profiles p on p.id = r.profile_id
    left join public.profiles rv on rv.id = r.reviewed_by
    where r.compound_id = p_compound and r.status = coalesce(p_status, 'pending'))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'pending', (select count(*) from public.resident_registration_requests where compound_id = p_compound and status = 'pending'),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by
        case when coalesce(p_status, 'pending') = 'pending' then extract(epoch from x.submitted_at) else -extract(epoch from x.reviewed_at) end) from (
        select * from f
        order by case when coalesce(p_status, 'pending') = 'pending' then extract(epoch from submitted_at) else -extract(epoch from reviewed_at) end
        limit least(greatest(coalesce(p_limit, 20), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb))
  into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff accounts (guards + admins). Creation is done by the admin-create-staff Edge Function.
-- ---------------------------------------------------------------------------
create or replace function public.admin_staff(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'profile_id', p.id, 'full_name', p.full_name, 'username', p.username, 'employee_id', p.employee_id, 'mobile', p.mobile,
      'role', m.role, 'status', p.status, 'created_at', m.created_at, 'is_self', p.id = auth.uid())
      order by m.role desc, p.status, p.full_name)
    from public.compound_memberships m join public.profiles p on p.id = m.profile_id
    where m.compound_id = p_compound and m.role in ('SECURITY_GUARD', 'ADMIN') and m.status = 'active'
      and p.status in ('active', 'suspended')), '[]'::jsonb);
end;
$$;

-- Account status: residents and staff of the admin's compound. The suspension reason is required.
create or replace function public.set_account_status(p_profile_id uuid, p_status public.account_status, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
  v_current public.account_status;
begin
  if p_status not in ('active', 'suspended') then perform app.fail('INVALID_STATUS'); end if;
  if p_profile_id = auth.uid() then perform app.fail('CANNOT_CHANGE_SELF'); end if;

  select m.compound_id into v_compound from public.compound_memberships m
  where m.profile_id = p_profile_id and m.status = 'active' and app.is_admin(m.compound_id)
  limit 1;
  if v_compound is null then perform app.fail('FORBIDDEN'); end if;
  if p_status = 'suspended' and length(btrim(coalesce(p_reason, ''))) < 3 then perform app.fail('REASON_REQUIRED'); end if;

  select status into v_current from public.profiles where id = p_profile_id for update;
  -- Only active <-> suspended here; pending/rejected accounts go through the registration center.
  if v_current not in ('active', 'suspended') then perform app.fail('INVALID_STATUS'); end if;
  if v_current = p_status then return; end if;

  update public.profiles set status = p_status, status_reason = case when p_status = 'suspended' then left(btrim(p_reason), 300) end
  where id = p_profile_id;
  perform app.audit(v_compound, 'account.' || p_status::text, 'profile', p_profile_id,
                    case when p_status = 'suspended' then jsonb_build_object('reason', left(btrim(p_reason), 300)) else '{}'::jsonb end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Settings: read all, write only the editable keys with validated shapes.
-- identity.capture_enabled and security.require_admin_mfa are operator-only.
-- ---------------------------------------------------------------------------
create or replace function public.admin_settings(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object(
    'visit.thresholds', app.setting(p_compound, 'visit.thresholds',
      '{"delivery":{"warning":15,"escalation":25},"visitor":{"warning":240,"escalation":480},"maintenance":{"warning":180,"escalation":360}}'::jsonb),
    'invitation.max_validity_hours', app.setting(p_compound, 'invitation.max_validity_hours', '24'::jsonb),
    'delivery.optional_fields', app.setting(p_compound, 'delivery.optional_fields',
      '{"company":false,"nationality":false,"vehicle":false,"mobile":false}'::jsonb),
    'retention.days', app.setting(p_compound, 'retention.days', '{"visits":365,"identity_after_last_visit":90,"notifications":90}'::jsonb),
    'identity.capture_enabled', app.setting(p_compound, 'identity.capture_enabled', 'false'::jsonb) = 'true'::jsonb,
    'security.require_admin_mfa', app.setting(p_compound, 'security.require_admin_mfa', 'true'::jsonb) <> 'false'::jsonb);
end;
$$;

create or replace function app.int_in(p jsonb, lo integer, hi integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'number' and (p #>> '{}') ~ '^[0-9]+$' and (p #>> '{}')::bigint between lo and hi
$$;

create or replace function app.valid_setting(p_key text, v jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text;
begin
  if p_key = 'visit.thresholds' then
    if jsonb_typeof(v) <> 'object' or (select count(*) from jsonb_object_keys(v)) <> 3 then return false; end if;
    foreach k in array array['delivery', 'visitor', 'maintenance'] loop
      if not (app.int_in(v -> k -> 'warning', 1, 1440) and app.int_in(v -> k -> 'escalation', 2, 2880)
              and (v -> k ->> 'warning')::integer < (v -> k ->> 'escalation')::integer
              and (select count(*) from jsonb_object_keys(v -> k)) = 2) then
        return false;
      end if;
    end loop;
    return true;
  elsif p_key = 'invitation.max_validity_hours' then
    return app.int_in(v, 1, 72);
  elsif p_key = 'delivery.optional_fields' then
    return jsonb_typeof(v) = 'object'
       and (select count(*) from jsonb_object_keys(v)) = 4
       and (select bool_and(key in ('company', 'nationality', 'vehicle', 'mobile') and jsonb_typeof(value) = 'boolean') from jsonb_each(v));
  elsif p_key = 'retention.days' then
    return jsonb_typeof(v) = 'object' and (select count(*) from jsonb_object_keys(v)) = 3
       and app.int_in(v -> 'visits', 30, 1825) and app.int_in(v -> 'identity_after_last_visit', 1, 365)
       and app.int_in(v -> 'notifications', 7, 365);
  end if;
  return false;
end;
$$;

create or replace function public.update_setting(p_compound uuid, p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_key in ('security.require_admin_mfa', 'identity.capture_enabled') then
    perform app.fail('FORBIDDEN', 'This setting can only be changed by the operator');
  end if;
  if not app.valid_setting(p_key, p_value) then perform app.fail('INVALID_SETTING'); end if;
  select value into v_old from public.system_settings where compound_id = p_compound and key = p_key;
  insert into public.system_settings (compound_id, key, value, updated_by)
  values (p_compound, p_key, p_value, auth.uid())
  on conflict (compound_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform app.audit(p_compound, 'settings.updated', 'system_setting', null,
                    jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value));
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function app.villa_rows(uuid), app.int_in(jsonb, integer, integer), app.valid_setting(text, jsonb)
  from public, anon, authenticated;
revoke all on function public.admin_villas(uuid, text, text, integer, integer), public.add_villas(uuid, text[]),
  public.set_villa_active(uuid, boolean),
  public.admin_residents(uuid, public.account_status, text, integer, integer),
  public.admin_registrations(uuid, public.registration_status, integer, integer),
  public.admin_staff(uuid), public.admin_settings(uuid),
  public.set_account_status(uuid, public.account_status, text), public.update_setting(uuid, text, jsonb)
  from public, anon;
grant execute on function public.admin_villas(uuid, text, text, integer, integer), public.add_villas(uuid, text[]),
  public.set_villa_active(uuid, boolean),
  public.admin_residents(uuid, public.account_status, text, integer, integer),
  public.admin_registrations(uuid, public.registration_status, integer, integer),
  public.admin_staff(uuid), public.admin_settings(uuid),
  public.set_account_status(uuid, public.account_status, text), public.update_setting(uuid, text, jsonb)
  to authenticated;
