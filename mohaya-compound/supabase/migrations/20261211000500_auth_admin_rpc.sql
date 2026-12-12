-- Mohaya Compound — authentication support and account administration RPCs.
-- Service-only functions are callable only with the service-role key from Edge Functions.

-- ---------------------------------------------------------------------------
-- Rate limiting (fixed window). Returns true if the hit is allowed.
-- ---------------------------------------------------------------------------
create or replace function public.rate_limit_hit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  insert into app.rate_limits as r (bucket, window_started_at, hits)
  values (p_bucket, now(), 1)
  on conflict (bucket) do update
    set hits = case when r.window_started_at < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_started_at = case when r.window_started_at < now() - make_interval(secs => p_window_seconds) then now() else r.window_started_at end
  returning hits into v_hits;
  return v_hits <= p_max;
end;
$$;

create or replace function public.rate_limit_reset(p_bucket text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from app.rate_limits where bucket = p_bucket
$$;

-- ---------------------------------------------------------------------------
-- Login identifier resolution (service role only — never exposed to clients).
--   RESIDENT        villa number  -> active primary resident, else pending/rejected registrant
--   SECURITY_GUARD  employee ID or username
--   ADMIN           username
-- Returns zero rows when nothing matches; the caller must respond generically.
-- ---------------------------------------------------------------------------
create or replace function public.resolve_login(p_compound_slug text, p_role public.app_role, p_identifier text)
returns table (user_id uuid, email text, status public.account_status)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
  v_ident text := btrim(p_identifier);
begin
  select c.id into v_compound from public.compounds c where c.slug = p_compound_slug;
  if v_compound is null or v_ident = '' then
    return;
  end if;

  if p_role = 'RESIDENT' then
    return query
      select u.id, u.email::text, p.status
      from public.villas v
      join public.compound_memberships m on m.villa_id = v.id and m.role = 'RESIDENT' and m.is_primary and m.status = 'active'
      join public.profiles p on p.id = m.profile_id
      join auth.users u on u.id = p.id
      where v.compound_id = v_compound and v.number = upper(v_ident)
      limit 1;
    if found then return; end if;

    return query
      select u.id, u.email::text, p.status
      from public.villas v
      join public.resident_registration_requests r on r.villa_id = v.id
      join public.profiles p on p.id = r.profile_id
      join auth.users u on u.id = p.id
      where v.compound_id = v_compound and v.number = upper(v_ident)
        and not exists (select 1 from public.compound_memberships m2 where m2.profile_id = p.id and m2.status = 'active')
      order by (r.status = 'pending') desc, r.submitted_at desc
      limit 1;
    return;
  end if;

  return query
    select u.id, u.email::text, p.status
    from public.profiles p
    join auth.users u on u.id = p.id
    join public.compound_memberships m on m.profile_id = p.id and m.compound_id = v_compound and m.role = p_role
    where (p.username = lower(v_ident) or (p_role = 'SECURITY_GUARD' and p.employee_id = upper(v_ident)))
    order by (m.status = 'active') desc
    limit 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- Resident self-registration (called by the auth-register Edge Function after it
-- created the auth user). Identity number arrives already HMAC'd/encrypted.
-- ---------------------------------------------------------------------------
create or replace function public.register_resident(
  p_user_id uuid,
  p_compound_slug text,
  p_villa_number text,
  p_full_name text,
  p_mobile text,
  p_national_id_hmac text,
  p_national_id_cipher text,
  p_national_id_last4 text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
  v_villa uuid;
  v_request uuid;
begin
  select c.id into v_compound from public.compounds c where c.slug = p_compound_slug;
  if v_compound is null then perform app.fail('COMPOUND_NOT_FOUND'); end if;

  select v.id into v_villa from public.villas v
  where v.compound_id = v_compound and v.number = upper(btrim(p_villa_number)) and v.is_active;
  if v_villa is null then perform app.fail('VILLA_NOT_FOUND'); end if;

  if exists (select 1 from public.compound_memberships m
             where m.villa_id = v_villa and m.role = 'RESIDENT' and m.is_primary and m.status = 'active') then
    perform app.fail('VILLA_ALREADY_REGISTERED');
  end if;
  if exists (select 1 from public.resident_registration_requests r where r.villa_id = v_villa and r.status = 'pending') then
    perform app.fail('VILLA_REGISTRATION_PENDING');
  end if;
  if p_national_id_hmac is not null and exists (
      select 1 from public.profiles p where p.national_id_hmac = p_national_id_hmac and p.id <> p_user_id) then
    perform app.fail('IDENTITY_ALREADY_REGISTERED');
  end if;

  insert into public.profiles (id, full_name, mobile, national_id_hmac, national_id_cipher, national_id_last4, status)
  values (p_user_id, btrim(p_full_name), p_mobile, p_national_id_hmac, p_national_id_cipher, p_national_id_last4, 'pending');

  insert into public.resident_registration_requests (compound_id, villa_id, profile_id, full_name, mobile)
  values (v_compound, v_villa, p_user_id, btrim(p_full_name), p_mobile)
  returning id into v_request;

  insert into public.audit_logs (compound_id, actor_id, action, entity_type, entity_id, details, row_hash)
  values (v_compound, p_user_id, 'registration.submitted', 'resident_registration_request', v_request,
          jsonb_build_object('villa', upper(btrim(p_villa_number))), '');

  perform app.notify_role(v_compound, 'ADMIN', 'registration_submitted',
    jsonb_build_object('villa', upper(btrim(p_villa_number))), '/admin/registrations', 'registration:' || v_request);

  return v_request;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: approve or reject a registration.
-- ---------------------------------------------------------------------------
create or replace function public.review_registration(p_request_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.resident_registration_requests;
  v_villa_number text;
begin
  select * into r from public.resident_registration_requests where id = p_request_id for update;
  if r.id is null then perform app.fail('NOT_FOUND'); end if;
  if not app.is_admin(r.compound_id) then perform app.fail('FORBIDDEN'); end if;
  if r.status <> 'pending' then perform app.fail('ALREADY_REVIEWED'); end if;

  select number into v_villa_number from public.villas where id = r.villa_id;

  if p_approve then
    if exists (select 1 from public.compound_memberships m
               where m.villa_id = r.villa_id and m.role = 'RESIDENT' and m.is_primary and m.status = 'active') then
      perform app.fail('VILLA_ALREADY_REGISTERED');
    end if;
    update public.resident_registration_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
     where id = r.id;
    update public.profiles set status = 'active', status_reason = null where id = r.profile_id;
    insert into public.compound_memberships (compound_id, profile_id, role, villa_id, is_primary)
    values (r.compound_id, r.profile_id, 'RESIDENT', r.villa_id, true);
    perform app.audit(r.compound_id, 'registration.approved', 'resident_registration_request', r.id,
                      jsonb_build_object('villa', v_villa_number));
    perform app.notify(r.compound_id, r.profile_id, 'registration_approved', '{}'::jsonb, '/resident', 'registration-result:' || r.id);
  else
    update public.resident_registration_requests
       set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
     where id = r.id;
    update public.profiles set status = 'rejected', status_reason = p_note where id = r.profile_id;
    perform app.audit(r.compound_id, 'registration.rejected', 'resident_registration_request', r.id,
                      jsonb_build_object('villa', v_villa_number));
    perform app.notify(r.compound_id, r.profile_id, 'registration_rejected', '{}'::jsonb, '/', 'registration-result:' || r.id);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: suspend / reactivate an account in their compound.
-- ---------------------------------------------------------------------------
create or replace function public.set_account_status(p_profile_id uuid, p_status public.account_status, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
begin
  if p_status not in ('active', 'suspended') then perform app.fail('INVALID_STATUS'); end if;
  if p_profile_id = auth.uid() then perform app.fail('CANNOT_CHANGE_SELF'); end if;

  select m.compound_id into v_compound from public.compound_memberships m
  where m.profile_id = p_profile_id and app.is_admin(m.compound_id)
  limit 1;
  if v_compound is null then perform app.fail('FORBIDDEN'); end if;

  update public.profiles set status = p_status, status_reason = p_reason where id = p_profile_id;
  perform app.audit(v_compound, 'account.' || p_status::text, 'profile', p_profile_id, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff accounts (guards / admins). The admin-create-staff Edge Function creates the auth user
-- with the service key, then calls this RPC WITH THE CALLER'S JWT, so app.is_admin() (incl. MFA)
-- decides. Only admins may create staff accounts.
-- ---------------------------------------------------------------------------
create or replace function public.create_staff_profile(
  p_user_id uuid,
  p_compound uuid,
  p_role public.app_role,
  p_full_name text,
  p_username text,
  p_employee_id text,
  p_mobile text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_role = 'RESIDENT' then perform app.fail('INVALID_ROLE'); end if;
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id and u.email like '%@accounts.mohaya.invalid') then
    perform app.fail('NOT_FOUND');
  end if;

  insert into public.profiles (id, full_name, mobile, username, employee_id, status)
  values (p_user_id, btrim(p_full_name), p_mobile, lower(btrim(p_username)), nullif(upper(btrim(p_employee_id)), ''), 'active');
  insert into public.compound_memberships (compound_id, profile_id, role) values (p_compound, p_user_id, p_role);
  perform app.audit(p_compound, 'staff.created', 'profile', p_user_id, jsonb_build_object('role', p_role));
end;
$$;

-- ---------------------------------------------------------------------------
-- Session bootstrap for the client: who am I, which role/villa, which compound.
-- ---------------------------------------------------------------------------
create or replace function public.my_context()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'mobile', p.mobile, 'status', p.status,
      'preferred_language', p.preferred_language, 'national_id_last4', p.national_id_last4),
    'memberships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'compound_id', m.compound_id, 'compound_slug', c.slug, 'compound_name_ar', c.name_ar, 'compound_name_en', c.name_en,
        'role', m.role, 'villa_id', m.villa_id, 'villa_number', v.number, 'is_primary', m.is_primary))
      from public.compound_memberships m
      join public.compounds c on c.id = m.compound_id
      left join public.villas v on v.id = m.villa_id
      where m.profile_id = p.id and m.status = 'active'), '[]'::jsonb),
    'registration', (
      select jsonb_build_object('status', r.status, 'villa_number', v.number, 'submitted_at', r.submitted_at)
      from public.resident_registration_requests r join public.villas v on v.id = r.villa_id
      where r.profile_id = p.id order by r.submitted_at desc limit 1),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'))
  from public.profiles p
  where p.id = auth.uid()
$$;

create or replace function public.set_preferred_language(p_lang text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles set preferred_language = p_lang where id = auth.uid() and p_lang in ('ar', 'en')
$$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language sql
security definer
set search_path = ''
as $$
  with u as (
    update public.notifications set read_at = now()
    where recipient_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
    returning 1)
  select count(*)::integer from u
$$;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth_secret, user_agent)
  select auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300)
  where auth.uid() is not null
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth_secret = excluded.auth_secret,
        user_agent = excluded.user_agent
$$;

-- Admin: update a compound setting (e.g. visit timer thresholds).
create or replace function public.update_setting(p_compound uuid, p_key text, p_value jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_key = 'security.require_admin_mfa' then perform app.fail('FORBIDDEN', 'MFA requirement can only be changed by the operator'); end if;
  insert into public.system_settings (compound_id, key, value, updated_by)
  values (p_compound, p_key, p_value, auth.uid())
  on conflict (compound_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform app.audit(p_compound, 'settings.updated', 'system_setting', null, jsonb_build_object('key', p_key));
end;
$$;

-- ---------------------------------------------------------------------------
-- Execute privileges
-- ---------------------------------------------------------------------------
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.rate_limit_reset(text) from public, anon, authenticated;
revoke all on function public.resolve_login(text, public.app_role, text) from public, anon, authenticated;
revoke all on function public.register_resident(uuid, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.verify_audit_chain() from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer), public.rate_limit_reset(text),
  public.resolve_login(text, public.app_role, text),
  public.register_resident(uuid, text, text, text, text, text, text, text),
  public.verify_audit_chain()
  to service_role;

revoke all on function public.review_registration(uuid, boolean, text), public.set_account_status(uuid, public.account_status, text),
  public.my_context(), public.set_preferred_language(text), public.mark_notifications_read(uuid[]),
  public.save_push_subscription(text, text, text, text), public.update_setting(uuid, text, jsonb),
  public.create_staff_profile(uuid, uuid, public.app_role, text, text, text, text)
  from public, anon;
grant execute on function public.review_registration(uuid, boolean, text), public.set_account_status(uuid, public.account_status, text),
  public.my_context(), public.set_preferred_language(text), public.mark_notifications_read(uuid[]),
  public.save_push_subscription(text, text, text, text), public.update_setting(uuid, text, jsonb),
  public.create_staff_profile(uuid, uuid, public.app_role, text, text, text, text)
  to authenticated;
