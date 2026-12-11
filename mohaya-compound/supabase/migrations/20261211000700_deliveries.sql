-- Mohaya Compound — Phase 4: delivery entry, worker lookup, resident delivery history, overdue sweep.
-- Identity numbers never reach these functions in plain text: the delivery-worker Edge Function
-- computes the keyed HMAC / ciphertext server-side and calls them with the guard's JWT.

-- Worker JSON used by the guard UI (no identity number, only last 4 digits).
create or replace function app.worker_json(p public.visitor_profiles)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'id_last4', p.id_last4, 'id_expiry', p.id_expiry,
    'last_visit_at', p.last_visit_at,
    'last_villa', (select v.number from public.access_visits a join public.villas v on v.id = a.villa_id
                   where a.visitor_profile_id = p.id order by a.checked_in_at desc limit 1),
    'inside', exists (select 1 from public.access_visits a where a.visitor_profile_id = p.id and a.status = 'inside'))
$$;

-- Name search; empty query = the 10 most recently seen workers.
create or replace function public.search_delivery_workers(p_compound uuid, p_query text default '')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := lower(btrim(coalesce(p_query, '')));
begin
  if not app.is_staff(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if length(v_q) > 60 then v_q := left(v_q, 60); end if;
  return coalesce((
    select jsonb_agg(app.worker_json(p) order by p.last_visit_at desc nulls last)
    from (
      select * from public.visitor_profiles p
      where p.compound_id = p_compound and p.is_delivery_worker
        and (v_q = '' or lower(p.full_name) like '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
      order by p.last_visit_at desc nulls last
      limit case when v_q = '' then 10 else 20 end
    ) p), '[]'::jsonb);
end;
$$;

-- Protected identity lookup (HMAC computed by the Edge Function).
create or replace function public.find_worker_by_identity(p_compound uuid, p_id_hmac text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.visitor_profiles;
begin
  if not app.is_staff(p_compound) then perform app.fail('FORBIDDEN'); end if;
  select * into p from public.visitor_profiles v where v.compound_id = p_compound and v.id_hmac = p_id_hmac;
  if p.id is null then return null; end if;
  return app.worker_json(p);
end;
$$;

-- Create (or return the existing) delivery worker profile. Never creates duplicates for the same identity.
create or replace function public.create_delivery_worker(
  p_compound uuid, p_full_name text,
  p_id_hmac text default null, p_id_cipher text default null, p_id_last4 text default null, p_id_expiry date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.visitor_profiles;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_id_hmac is not null and app.setting(p_compound, 'identity.capture_enabled', 'false'::jsonb) <> 'true'::jsonb then
    perform app.fail('IDENTITY_CAPTURE_DISABLED');
  end if;
  if length(btrim(coalesce(p_full_name, ''))) < 3 then perform app.fail('NAME_TOO_SHORT'); end if;

  if p_id_hmac is not null then
    select * into p from public.visitor_profiles v where v.compound_id = p_compound and v.id_hmac = p_id_hmac;
    if p.id is not null then
      if not p.is_delivery_worker or p.id_expiry is distinct from coalesce(p_id_expiry, p.id_expiry) then
        update public.visitor_profiles
           set is_delivery_worker = true, id_expiry = coalesce(p_id_expiry, id_expiry)
         where id = p.id returning * into p;
      end if;
      return app.worker_json(p);
    end if;
  end if;

  insert into public.visitor_profiles (compound_id, full_name, id_hmac, id_cipher, id_last4, id_expiry, is_delivery_worker, created_by)
  values (p_compound, btrim(p_full_name), p_id_hmac, p_id_cipher, p_id_last4, p_id_expiry, true, auth.uid())
  returning * into p;
  perform app.audit(p_compound, 'delivery_worker.created', 'visitor_profile', p.id,
                    jsonb_build_object('with_identity', p_id_hmac is not null));
  return app.worker_json(p);
end;
$$;

-- Villas for the guard's villa-number check.
create or replace function public.villa_directory(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_staff(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'number', v.number,
      'has_resident', exists (select 1 from public.compound_memberships m join public.profiles pr on pr.id = m.profile_id
                              where m.villa_id = v.id and m.role = 'RESIDENT' and m.status = 'active' and pr.status = 'active'))
      order by (case when v.number ~ '^[0-9]+$' then v.number::integer end), v.number)
    from public.villas v where v.compound_id = p_compound and v.is_active), '[]'::jsonb);
end;
$$;

-- Express delivery check-in: one transaction, idempotent per client request id.
create or replace function public.check_in_delivery(
  p_compound uuid, p_visitor_profile_id uuid, p_villa_number text, p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.visitor_profiles;
  a public.access_visits;
  v_villa public.villas;
  v_notified integer;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;

  if p_client_request_id is not null then
    select * into a from public.access_visits where client_request_id = p_client_request_id;
    if a.id is not null then
      if a.compound_id <> p_compound then perform app.fail('FORBIDDEN'); end if;
      select * into v_villa from public.villas where id = a.villa_id;
      return jsonb_build_object('visit_id', a.id, 'villa_number', v_villa.number, 'checked_in_at', a.checked_in_at,
        'residents_notified', (select count(*) from public.notifications n where n.dedupe_key = 'delivery-entered:' || a.id));
    end if;
  end if;

  select * into w from public.visitor_profiles where id = p_visitor_profile_id and compound_id = p_compound for update;
  if w.id is null or not w.is_delivery_worker then perform app.fail('NOT_FOUND'); end if;

  select * into v_villa from public.villas
  where compound_id = p_compound and number = upper(btrim(p_villa_number)) and is_active;
  if v_villa.id is null then perform app.fail('VILLA_NOT_FOUND'); end if;

  if exists (select 1 from public.access_visits where visitor_profile_id = w.id and status = 'inside') then
    perform app.fail('ALREADY_INSIDE');
  end if;

  insert into public.access_visits (compound_id, villa_id, kind, visitor_profile_id, visitor_name, checked_in_by, client_request_id)
  values (p_compound, v_villa.id, 'delivery', w.id, w.full_name, auth.uid(), p_client_request_id)
  returning * into a;

  update public.visitor_profiles set last_visit_at = a.checked_in_at where id = w.id;

  perform app.notify_villa(v_villa.id, 'delivery_entered',
    jsonb_build_object('villa', v_villa.number, 'name', split_part(w.full_name, ' ', 1)),
    '/resident/deliveries', 'delivery-entered:' || a.id);
  select count(*) into v_notified from public.notifications n where n.dedupe_key = 'delivery-entered:' || a.id;

  perform app.audit(p_compound, 'delivery.checked_in', 'access_visit', a.id, jsonb_build_object('villa', v_villa.number));

  return jsonb_build_object('visit_id', a.id, 'villa_number', v_villa.number, 'checked_in_at', a.checked_in_at,
                            'residents_notified', v_notified);
end;
$$;

-- Resident delivery history (their villa only). Worker first name only.
create or replace function public.resident_deliveries(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from app.my_villa_ids()) then perform app.fail('FORBIDDEN'); end if;
  return coalesce((
    select jsonb_agg(x order by x.checked_in_at desc) from (
      select a.id, split_part(a.visitor_name, ' ', 1) as visitor_name, a.checked_in_at, a.checked_out_at,
             a.duration_minutes, c.response, a.missing_confirmation
      from public.access_visits a
      left join public.delivery_confirmations c on c.visit_id = a.id
      where a.villa_id in (select app.my_villa_ids()) and a.kind = 'delivery'
      order by a.checked_in_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) x), '[]'::jsonb);
end;
$$;

-- Overdue sweep: raises one alert per visit past its escalation threshold and notifies guards.
-- Runs every minute via pg_cron where available (hosted Supabase); callable by the service role.
create or replace function public.sweep_overdue_visits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select a.id, a.compound_id, a.villa_id, a.kind, v.number as villa_number
    from public.access_visits a
    join public.villas v on v.id = a.villa_id
    cross join lateral app.visit_thresholds(a.compound_id, a.kind) t
    where a.status = 'inside' and a.overdue_at is null
      and a.checked_in_at < now() - make_interval(mins => t.escalation)
    for update of a skip locked
  loop
    update public.access_visits set overdue_at = now() where id = r.id;
    insert into public.security_alerts (compound_id, kind, visit_id, villa_id)
    values (r.compound_id, 'visit_overdue', r.id, r.villa_id)
    on conflict do nothing;
    perform app.notify_role(r.compound_id, 'SECURITY_GUARD', 'visit_overdue',
      jsonb_build_object('villa', r.villa_number, 'kind', r.kind), '/guard/inside', 'overdue:' || r.id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('mohaya-sweep-overdue', '* * * * *', 'select public.sweep_overdue_visits()');
  end if;
end $$;

revoke all on function app.worker_json(public.visitor_profiles) from public, anon, authenticated;
revoke all on function public.search_delivery_workers(uuid, text), public.find_worker_by_identity(uuid, text),
  public.create_delivery_worker(uuid, text, text, text, text, date), public.villa_directory(uuid),
  public.check_in_delivery(uuid, uuid, text, uuid), public.resident_deliveries(integer)
  from public, anon;
grant execute on function public.search_delivery_workers(uuid, text), public.find_worker_by_identity(uuid, text),
  public.create_delivery_worker(uuid, text, text, text, text, date), public.villa_directory(uuid),
  public.check_in_delivery(uuid, uuid, text, uuid), public.resident_deliveries(integer)
  to authenticated;
revoke all on function public.sweep_overdue_visits() from public, anon, authenticated;
grant execute on function public.sweep_overdue_visits() to service_role;
