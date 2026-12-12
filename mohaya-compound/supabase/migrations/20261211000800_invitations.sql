-- Mohaya Compound — Phase 5: visitor invitations, QR passes, visitor check-in, walk-in approval requests.
--
-- Pass tokens are opaque: base64url(HMAC-SHA256(invitation id, DB-held secret)), 43 chars, 256 bits.
-- Only SHA-256(token) is stored on the invitation. Because the token is derived from a secret the
-- resident can re-open and re-share the same pass, but the token reveals nothing about the visitor.
-- The secret lives in app.secrets, which no API role can read.

create table if not exists app.secrets (
  key text primary key,
  value bytea not null,
  created_at timestamptz not null default now()
);
revoke all on app.secrets from public, anon, authenticated;
insert into app.secrets (key, value) values ('pass_token_key', extensions.gen_random_bytes(32))
on conflict (key) do nothing;

create or replace function app.pass_token(p_invitation uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select rtrim(translate(encode(extensions.hmac(convert_to(p_invitation::text, 'UTF8'), s.value, 'sha256'), 'base64'),
                         '+/', '-_'), '=')
  from app.secrets s where s.key = 'pass_token_key'
$$;

create or replace function app.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
$$;

-- Effective pass state at the gate. Entry opens 30 minutes before the visit starts.
create or replace function app.pass_result(i public.visitor_invitations)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when i.id is null then 'not_found'
    when i.status = 'active' and now() > i.valid_until then 'expired'
    when i.status = 'active' and now() < i.valid_from - interval '30 minutes' then 'not_yet'
    when i.status = 'active' then 'valid'
    when i.status = 'pending_approval' and now() > i.valid_until then 'expired'
    else i.status::text
  end
$$;

create or replace function app.effective_status(i public.visitor_invitations)
returns text
language sql
stable
set search_path = ''
as $$
  select case when i.status in ('active', 'pending_approval') and now() > i.valid_until then 'expired'
              else i.status::text end
$$;

create or replace function app.invitation_json(i public.visitor_invitations)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id, 'visitor_name', i.visitor_name, 'visitor_mobile', i.visitor_mobile,
    'valid_from', i.valid_from, 'valid_until', i.valid_until, 'status', app.effective_status(i),
    'origin', i.origin, 'used_at', i.used_at, 'created_at', i.created_at)
$$;

-- The caller's active resident villa (one villa per resident in this release).
create or replace function app.my_resident_villa(out villa_id uuid, out compound_id uuid, out villa_number text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.villa_id, m.compound_id, v.number
  from public.compound_memberships m
  join public.profiles p on p.id = m.profile_id
  join public.villas v on v.id = m.villa_id
  where m.profile_id = auth.uid() and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active'
  limit 1
$$;

-- ---------------------------------------------------------------------------
-- Resident
-- ---------------------------------------------------------------------------
create or replace function public.my_invitations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me record;
begin
  select * into me from app.my_resident_villa();
  if me.villa_id is null then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object(
    'requests', coalesce((
      select jsonb_agg(app.invitation_json(i) order by i.created_at desc) from public.visitor_invitations i
      where i.villa_id = me.villa_id and i.origin = 'guard_request' and i.status = 'pending_approval'
        and i.valid_until > now()), '[]'::jsonb),
    'upcoming', coalesce((
      select jsonb_agg(app.invitation_json(i) order by i.valid_from) from public.visitor_invitations i
      where i.villa_id = me.villa_id and i.origin = 'resident' and i.status = 'active' and i.valid_until > now()), '[]'::jsonb),
    'past', coalesce((
      select jsonb_agg(app.invitation_json(x) order by x.valid_from desc) from (
        select * from public.visitor_invitations i
        where i.villa_id = me.villa_id
          and not (i.status = 'active' and i.valid_until > now() and i.origin = 'resident')
          and not (i.status = 'pending_approval' and i.valid_until > now())
        order by i.valid_from desc limit 30) x), '[]'::jsonb));
end;
$$;

create or replace function public.create_invitation(
  p_visitor_name text, p_visitor_mobile text, p_valid_from timestamptz, p_hours integer, p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
  i public.visitor_invitations;
  v_id uuid := gen_random_uuid();
  v_name text := btrim(coalesce(p_visitor_name, ''));
  v_max integer;
begin
  select * into me from app.my_resident_villa();
  if me.villa_id is null then perform app.fail('FORBIDDEN'); end if;

  if p_client_request_id is not null then
    select * into i from public.visitor_invitations where client_request_id = p_client_request_id;
    if i.id is not null then
      if i.created_by <> auth.uid() then perform app.fail('FORBIDDEN'); end if;
      return jsonb_build_object('id', i.id, 'token', app.pass_token(i.id));
    end if;
  end if;

  if length(v_name) < 2 or length(v_name) > 120 then perform app.fail('NAME_TOO_SHORT'); end if;
  if p_visitor_mobile is null or p_visitor_mobile !~ '^\+9665[0-9]{8}$' then perform app.fail('INVALID_MOBILE'); end if;
  v_max := coalesce((app.setting(me.compound_id, 'invitation.max_validity_hours', '24'::jsonb))::text::integer, 24);
  if p_hours is null or p_hours not in (2, 4, 8, 24) or p_hours > v_max then perform app.fail('INVALID_VALIDITY'); end if;
  if p_valid_from is null or p_valid_from < now() - interval '15 minutes' then perform app.fail('IN_PAST'); end if;
  if p_valid_from > now() + interval '30 days' then perform app.fail('TOO_FAR'); end if;

  begin
    insert into public.visitor_invitations (id, compound_id, villa_id, created_by, origin, visitor_name, visitor_mobile,
                                            valid_from, valid_until, token_hash, status, client_request_id)
    values (v_id, me.compound_id, me.villa_id, auth.uid(), 'resident', v_name, p_visitor_mobile,
            p_valid_from, p_valid_from + make_interval(hours => p_hours), app.token_hash(app.pass_token(v_id)),
            'active', p_client_request_id)
    returning * into i;
  exception when unique_violation then
    perform app.fail('DUPLICATE_INVITATION');
  end;

  -- Security is told immediately. First name only in the push payload.
  perform app.notify_role(me.compound_id, 'SECURITY_GUARD', 'invitation_created',
    jsonb_build_object('villa', me.villa_number, 'name', split_part(v_name, ' ', 1), 'from', i.valid_from),
    '/guard/visitor', 'invitation-created:' || i.id);
  perform app.audit(me.compound_id, 'invitation.created', 'visitor_invitation', i.id,
    jsonb_build_object('villa', me.villa_number, 'hours', p_hours));

  return jsonb_build_object('id', i.id, 'token', app.pass_token(i.id));
end;
$$;

-- Re-open the pass to share it again (only while it can still be used).
create or replace function public.invitation_token(p_invitation_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
begin
  select * into i from public.visitor_invitations where id = p_invitation_id;
  if i.id is null or not app.is_resident_of(i.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if app.effective_status(i) <> 'active' then perform app.fail('NOT_ACTIVE'); end if;
  return app.pass_token(i.id);
end;
$$;

create or replace function public.cancel_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
begin
  select * into i from public.visitor_invitations where id = p_invitation_id for update;
  if i.id is null or not app.is_resident_of(i.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if app.effective_status(i) not in ('active', 'pending_approval') then perform app.fail('NOT_CANCELLABLE'); end if;
  update public.visitor_invitations set status = 'cancelled', cancelled_at = now(), decided_by = auth.uid()
  where id = i.id;
  perform app.audit(i.compound_id, 'invitation.cancelled', 'visitor_invitation', i.id, '{}'::jsonb);
end;
$$;

-- Resident answers a walk-in request raised by the gate.
create or replace function public.decide_gate_request(p_invitation_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
begin
  select * into i from public.visitor_invitations where id = p_invitation_id for update;
  if i.id is null or not app.is_resident_of(i.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if i.origin <> 'guard_request' or app.effective_status(i) <> 'pending_approval' then perform app.fail('NOT_PENDING'); end if;
  if p_approve then
    update public.visitor_invitations
      set status = 'active', token_hash = app.token_hash(app.pass_token(i.id)), decided_by = auth.uid()
    where id = i.id;
  else
    update public.visitor_invitations set status = 'declined', decided_by = auth.uid() where id = i.id;
  end if;
  perform app.audit(i.compound_id, case when p_approve then 'gate_request.approved' else 'gate_request.declined' end,
    'visitor_invitation', i.id, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Public pass page (no login). Returns only what the visitor's pass shows.
-- ---------------------------------------------------------------------------
create or replace function public.get_pass(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,64}$' then return null; end if;
  select * into i from public.visitor_invitations where token_hash = app.token_hash(p_token);
  if i.id is null then return null; end if;
  return (
    select jsonb_build_object(
      'compound_name_ar', c.name_ar, 'compound_name_en', c.name_en, 'maps_url', c.maps_url,
      'visitor_name', i.visitor_name, 'villa_number', v.number,
      'valid_from', i.valid_from, 'valid_until', i.valid_until, 'status', app.effective_status(i))
    from public.compounds c, public.villas v
    where c.id = i.compound_id and v.id = i.villa_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Guard
-- ---------------------------------------------------------------------------
create or replace function app.gate_invitation_json(i public.visitor_invitations)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', i.id, 'visitor_name', i.visitor_name, 'villa_number', v.number,
                            'valid_from', i.valid_from, 'valid_until', i.valid_until)
  from public.villas v where v.id = i.villa_id
$$;

create or replace function public.validate_pass(p_compound uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
  v_result text;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_token ~ '^[A-Za-z0-9_-]{32,64}$' then
    select * into i from public.visitor_invitations
    where token_hash = app.token_hash(p_token) and compound_id = p_compound;
  end if;
  v_result := app.pass_result(i);
  if v_result <> 'valid' then
    perform app.audit(p_compound, 'pass.rejected', 'visitor_invitation', i.id, jsonb_build_object('result', v_result));
  end if;
  return jsonb_build_object('result', v_result,
    'invitation', case when i.id is null then null else app.gate_invitation_json(i) end);
end;
$$;

-- Single transactional admission used by QR check-in and approved walk-ins.
create or replace function app.admit_invitation(p_id uuid, p_client_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
  a public.access_visits;
  v_villa text;
  v_result text;
begin
  select * into i from public.visitor_invitations where id = p_id for update;
  v_result := app.pass_result(i);
  if v_result <> 'valid' then perform app.fail('PASS_' || upper(v_result)); end if;

  insert into public.access_visits (compound_id, villa_id, kind, invitation_id, visitor_name, checked_in_by, client_request_id)
  values (i.compound_id, i.villa_id, 'visitor', i.id, i.visitor_name, auth.uid(), p_client_request_id)
  returning * into a;
  update public.visitor_invitations set status = 'used', used_at = a.checked_in_at where id = i.id;

  select number into v_villa from public.villas where id = i.villa_id;
  perform app.notify_villa(i.villa_id, 'visitor_arrived',
    jsonb_build_object('villa', v_villa, 'name', split_part(i.visitor_name, ' ', 1)),
    '/resident/visitors', 'visitor-arrived:' || a.id);
  perform app.audit(i.compound_id, 'visitor.checked_in', 'access_visit', a.id,
    jsonb_build_object('villa', v_villa, 'invitation', i.id, 'origin', i.origin));

  return jsonb_build_object('visit_id', a.id, 'visitor_name', i.visitor_name, 'villa_number', v_villa,
                            'checked_in_at', a.checked_in_at);
end;
$$;

create or replace function app.replay_admission(p_compound uuid, p_client_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.access_visits;
begin
  if p_client_request_id is null then return null; end if;
  select * into a from public.access_visits where client_request_id = p_client_request_id;
  if a.id is null then return null; end if;
  if a.compound_id <> p_compound then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object('visit_id', a.id, 'visitor_name', a.visitor_name,
    'villa_number', (select number from public.villas where id = a.villa_id), 'checked_in_at', a.checked_in_at);
end;
$$;

create or replace function public.check_in_visitor(p_compound uuid, p_token text, p_client_request_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_prev jsonb;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  v_prev := app.replay_admission(p_compound, p_client_request_id);
  if v_prev is not null then return v_prev; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,64}$' then perform app.fail('PASS_NOT_FOUND'); end if;
  select id into v_id from public.visitor_invitations where token_hash = app.token_hash(p_token) and compound_id = p_compound;
  if v_id is null then perform app.fail('PASS_NOT_FOUND'); end if;
  return app.admit_invitation(v_id, p_client_request_id);
end;
$$;

-- Walk-in visitor: the gate asks the villa's residents to approve before admission.
create or replace function public.request_gate_approval(p_compound uuid, p_villa_number text, p_visitor_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_villa public.villas;
  v_name text := btrim(coalesce(p_visitor_name, ''));
  v_id uuid;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if length(v_name) < 2 or length(v_name) > 120 then perform app.fail('NAME_TOO_SHORT'); end if;
  select * into v_villa from public.villas
  where compound_id = p_compound and number = upper(btrim(coalesce(p_villa_number, ''))) and is_active;
  if v_villa.id is null then perform app.fail('VILLA_NOT_FOUND'); end if;
  if not exists (select 1 from public.compound_memberships m join public.profiles p on p.id = m.profile_id
                 where m.villa_id = v_villa.id and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active') then
    perform app.fail('NO_RESIDENT');
  end if;

  -- Same visitor already waiting for this villa: reuse the open request (no duplicates).
  select id into v_id from public.visitor_invitations
  where villa_id = v_villa.id and origin = 'guard_request' and status = 'pending_approval'
    and lower(visitor_name) = lower(v_name) and valid_until > now();
  if v_id is not null then return jsonb_build_object('id', v_id); end if;

  insert into public.visitor_invitations (compound_id, villa_id, created_by, origin, visitor_name, valid_from, valid_until, status)
  values (p_compound, v_villa.id, auth.uid(), 'guard_request', v_name, now(), now() + interval '2 hours', 'pending_approval')
  returning id into v_id;

  perform app.notify_villa(v_villa.id, 'invitation_approval_requested',
    jsonb_build_object('villa', v_villa.number, 'name', split_part(v_name, ' ', 1)),
    '/resident/visitors', 'gate-request:' || v_id);
  perform app.audit(p_compound, 'gate_request.created', 'visitor_invitation', v_id, jsonb_build_object('villa', v_villa.number));
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.gate_requests(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', i.id, 'visitor_name', i.visitor_name, 'villa_number', v.number,
                                        'status', app.effective_status(i), 'created_at', i.created_at)
                     order by i.created_at desc)
    from public.visitor_invitations i join public.villas v on v.id = i.villa_id
    where i.compound_id = p_compound and i.origin = 'guard_request'
      and i.status in ('pending_approval', 'active', 'declined') and i.created_at > now() - interval '4 hours'
      and i.valid_until > now() - interval '30 minutes'), '[]'::jsonb);
end;
$$;

create or replace function public.admit_gate_request(p_compound uuid, p_invitation_id uuid, p_client_request_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.visitor_invitations;
  v_prev jsonb;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  v_prev := app.replay_admission(p_compound, p_client_request_id);
  if v_prev is not null then return v_prev; end if;
  select * into i from public.visitor_invitations where id = p_invitation_id and compound_id = p_compound;
  if i.id is null or i.origin <> 'guard_request' then perform app.fail('NOT_FOUND'); end if;
  if i.status = 'pending_approval' then perform app.fail('NOT_APPROVED'); end if;
  return app.admit_invitation(i.id, p_client_request_id);
end;
$$;

-- Housekeeping: mark lapsed invitations as expired (status is also computed on read).
create or replace function public.expire_invitations()
returns integer
language sql
security definer
set search_path = ''
as $$
  with x as (
    update public.visitor_invitations set status = 'expired'
    where status in ('active', 'pending_approval') and valid_until < now()
    returning 1)
  select count(*)::integer from x
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mohaya-expire-invitations', '*/5 * * * *', 'select public.expire_invitations()');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function app.pass_token(uuid), app.token_hash(text), app.pass_result(public.visitor_invitations),
  app.effective_status(public.visitor_invitations), app.invitation_json(public.visitor_invitations),
  app.my_resident_villa(), app.gate_invitation_json(public.visitor_invitations), app.admit_invitation(uuid, uuid),
  app.replay_admission(uuid, uuid)
  from public, anon, authenticated;

revoke all on function public.my_invitations(), public.create_invitation(text, text, timestamptz, integer, uuid),
  public.invitation_token(uuid), public.cancel_invitation(uuid), public.decide_gate_request(uuid, boolean),
  public.get_pass(text), public.validate_pass(uuid, text), public.check_in_visitor(uuid, text, uuid),
  public.request_gate_approval(uuid, text, text), public.gate_requests(uuid), public.admit_gate_request(uuid, uuid, uuid),
  public.expire_invitations()
  from public, anon;

grant execute on function public.my_invitations(), public.create_invitation(text, text, timestamptz, integer, uuid),
  public.invitation_token(uuid), public.cancel_invitation(uuid), public.decide_gate_request(uuid, boolean),
  public.validate_pass(uuid, text), public.check_in_visitor(uuid, text, uuid),
  public.request_gate_approval(uuid, text, text), public.gate_requests(uuid), public.admit_gate_request(uuid, uuid, uuid)
  to authenticated;
grant execute on function public.get_pass(text) to anon, authenticated;
revoke all on function public.expire_invitations() from authenticated;
grant execute on function public.expire_invitations() to service_role;
