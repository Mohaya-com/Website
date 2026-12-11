-- Mohaya Compound — dashboard read models and the first operational actions
-- (delivery confirmation by residents, check-out by guards).
-- Each dashboard is ONE call that returns everything the screen needs (minimal network requests).

-- Visit timer thresholds for a compound and kind, from settings (minutes).
create or replace function app.visit_thresholds(p_compound uuid, p_kind public.visit_kind)
returns table (warning integer, escalation integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((app.setting(p_compound, 'visit.thresholds', '{}'::jsonb) -> p_kind::text ->> 'warning')::integer,
             case p_kind when 'delivery' then 15 when 'visitor' then 240 else 180 end),
    coalesce((app.setting(p_compound, 'visit.thresholds', '{}'::jsonb) -> p_kind::text ->> 'escalation')::integer,
             case p_kind when 'delivery' then 25 when 'visitor' then 480 else 360 end)
$$;

-- ---------------------------------------------------------------------------
-- Resident dashboard
-- ---------------------------------------------------------------------------
create or replace function public.resident_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_villa uuid;
  v_compound uuid;
begin
  select m.villa_id, m.compound_id into v_villa, v_compound
  from public.compound_memberships m join public.profiles p on p.id = m.profile_id
  where m.profile_id = auth.uid() and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active'
  limit 1;
  if v_villa is null then perform app.fail('FORBIDDEN'); end if;

  return jsonb_build_object(
    'active_deliveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'visitor_name', split_part(a.visitor_name, ' ', 1), 'checked_in_at', a.checked_in_at,
        'response', c.response) order by a.checked_in_at desc)
      from public.access_visits a
      left join public.delivery_confirmations c on c.visit_id = a.id
      where a.villa_id = v_villa and a.kind = 'delivery' and a.status = 'inside'), '[]'::jsonb),
    'expected_visitors', (
      select count(*) from public.visitor_invitations i
      where i.villa_id = v_villa and i.status = 'active' and i.valid_until > now()
        and i.valid_from < now() + interval '24 hours'),
    'visitors_inside', (
      select count(*) from public.access_visits a where a.villa_id = v_villa and a.status = 'inside' and a.kind <> 'delivery'),
    'open_maintenance', (
      select count(*) from public.maintenance_requests r
      where r.villa_id = v_villa and r.status not in ('closed', 'cancelled')),
    'unread_notifications', (
      select count(*) from public.notifications n where n.recipient_id = auth.uid() and n.read_at is null)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Guard dashboard
-- ---------------------------------------------------------------------------
create or replace function public.guard_dashboard(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_staff(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object(
    'inside', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'kind', a.kind, 'visitor_name', a.visitor_name, 'villa_number', v.number,
        'checked_in_at', a.checked_in_at, 'confirmed', c.response,
        'warning', t.warning, 'escalation', t.escalation) order by a.checked_in_at)
      from public.access_visits a
      join public.villas v on v.id = a.villa_id
      left join public.delivery_confirmations c on c.visit_id = a.id
      cross join lateral app.visit_thresholds(a.compound_id, a.kind) t
      where a.compound_id = p_compound and a.status = 'inside'), '[]'::jsonb),
    'expected_today', (
      select count(*) from public.visitor_invitations i
      where i.compound_id = p_compound and i.status = 'active'
        and i.valid_until > now()
        and (i.valid_from at time zone 'Asia/Riyadh')::date <= (now() at time zone 'Asia/Riyadh')::date),
    'open_alerts', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'villa_number', v.number, 'created_at', s.created_at)
                       order by s.created_at desc)
      from public.security_alerts s left join public.villas v on v.id = s.villa_id
      where s.compound_id = p_compound and s.status = 'open'), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin dashboard KPIs (Phase 8 adds trends and reports)
-- ---------------------------------------------------------------------------
create or replace function public.admin_dashboard(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object(
    'total_villas', (select count(*) from public.villas where compound_id = p_compound and is_active),
    'registered_villas', (select count(distinct m.villa_id) from public.compound_memberships m
                          where m.compound_id = p_compound and m.role = 'RESIDENT' and m.status = 'active'),
    'active_residents', (select count(*) from public.compound_memberships m join public.profiles p on p.id = m.profile_id
                         where m.compound_id = p_compound and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active'),
    'pending_registrations', (select count(*) from public.resident_registration_requests
                              where compound_id = p_compound and status = 'pending'),
    'visitors_today', (select count(*) from public.access_visits
                       where compound_id = p_compound and kind <> 'delivery' and checked_in_at >= v_today_start),
    'deliveries_today', (select count(*) from public.access_visits
                         where compound_id = p_compound and kind = 'delivery' and checked_in_at >= v_today_start),
    'inside_now', (select count(*) from public.access_visits where compound_id = p_compound and status = 'inside'),
    'overdue_now', (select count(*) from public.access_visits a cross join lateral app.visit_thresholds(a.compound_id, a.kind) t
                    where a.compound_id = p_compound and a.status = 'inside'
                      and a.checked_in_at < now() - make_interval(mins => t.escalation)),
    'avg_delivery_minutes', (select round(avg(duration_minutes)::numeric, 1) from public.access_visits
                             where compound_id = p_compound and kind = 'delivery' and status = 'exited'
                               and checked_in_at >= now() - interval '30 days'),
    'open_maintenance', (select count(*) from public.maintenance_requests
                         where compound_id = p_compound and status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')),
    'completed_maintenance', (select count(*) from public.maintenance_requests
                              where compound_id = p_compound and status in ('completed', 'resident_confirmed', 'closed')),
    'urgent_maintenance', (select count(*) from public.maintenance_requests
                           where compound_id = p_compound and priority = 'urgent' and status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')),
    'satisfaction', (select round(avg(rating)::numeric, 1) from public.maintenance_requests
                     where compound_id = p_compound and rating is not null),
    'open_alerts', (select count(*) from public.security_alerts where compound_id = p_compound and status = 'open'),
    'pending_list', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'full_name', r.full_name, 'villa_number', v.number,
                                          'mobile', r.mobile, 'submitted_at', r.submitted_at) order by r.submitted_at)
      from public.resident_registration_requests r join public.villas v on v.id = r.villa_id
      where r.compound_id = p_compound and r.status = 'pending'), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Resident responds to a delivery: "received" or "not mine".
-- Never checks the worker out. "not_mine" raises a security alert for investigation.
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_delivery(p_visit_id uuid, p_response public.delivery_response)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.access_visits;
  v_villa_number text;
begin
  select * into a from public.access_visits where id = p_visit_id for update;
  if a.id is null or not app.is_resident_of(a.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if a.kind <> 'delivery' then perform app.fail('NOT_A_DELIVERY'); end if;
  if exists (select 1 from public.delivery_confirmations where visit_id = a.id) then perform app.fail('ALREADY_RESPONDED'); end if;

  select number into v_villa_number from public.villas where id = a.villa_id;
  insert into public.delivery_confirmations (compound_id, visit_id, villa_id, response, responded_by)
  values (a.compound_id, a.id, a.villa_id, p_response, auth.uid());

  if p_response = 'received' then
    perform app.notify_role(a.compound_id, 'SECURITY_GUARD', 'delivery_received',
      jsonb_build_object('villa', v_villa_number), '/guard', 'delivery-received:' || a.id);
  else
    insert into public.security_alerts (compound_id, kind, visit_id, villa_id)
    values (a.compound_id, 'delivery_rejected', a.id, a.villa_id)
    on conflict do nothing;
    perform app.notify_role(a.compound_id, 'SECURITY_GUARD', 'delivery_rejected',
      jsonb_build_object('villa', v_villa_number), '/guard', 'delivery-rejected:' || a.id);
  end if;
  perform app.audit(a.compound_id, 'delivery.' || p_response::text, 'access_visit', a.id, '{}'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Guard records departure. One tap. Idempotent per visit: a second call is refused.
-- Missing delivery confirmation never blocks exit; it is flagged instead.
-- ---------------------------------------------------------------------------
create or replace function public.check_out_visit(p_visit_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.access_visits;
  v_villa_number text;
  v_missing boolean;
begin
  select * into a from public.access_visits where id = p_visit_id for update;
  if a.id is null or not app.is_staff(a.compound_id) then perform app.fail('NOT_FOUND'); end if;
  if a.status = 'exited' then perform app.fail('ALREADY_CHECKED_OUT'); end if;

  v_missing := a.kind = 'delivery' and not exists (select 1 from public.delivery_confirmations c where c.visit_id = a.id);

  update public.access_visits
     set status = 'exited', checked_out_at = now(), checked_out_by = auth.uid(), missing_confirmation = v_missing
   where id = a.id
  returning * into a;

  select number into v_villa_number from public.villas where id = a.villa_id;

  if v_missing then
    insert into public.security_alerts (compound_id, kind, visit_id, villa_id)
    values (a.compound_id, 'missing_confirmation', a.id, a.villa_id)
    on conflict do nothing;
  end if;
  -- Close any open overdue alert for this visit.
  update public.security_alerts set status = 'resolved', resolved_at = now(), resolved_by = auth.uid()
   where visit_id = a.id and kind = 'visit_overdue' and status <> 'resolved';

  perform app.notify_villa(a.villa_id,
    case when a.kind = 'delivery' then 'delivery_exited'::public.notification_event else 'visitor_exited'::public.notification_event end,
    jsonb_build_object('villa', v_villa_number, 'name', split_part(a.visitor_name, ' ', 1), 'minutes', a.duration_minutes),
    '/resident', 'exit:' || a.id);
  perform app.audit(a.compound_id, 'visit.checked_out', 'access_visit', a.id,
                    jsonb_build_object('minutes', a.duration_minutes, 'missing_confirmation', v_missing));

  return jsonb_build_object('id', a.id, 'checked_out_at', a.checked_out_at, 'duration_minutes', a.duration_minutes,
                            'missing_confirmation', v_missing);
end;
$$;

-- Guard/admin acknowledges or resolves an alert.
create or replace function public.update_alert(p_alert_id uuid, p_status public.alert_status)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
begin
  select compound_id into v_compound from public.security_alerts where id = p_alert_id;
  if v_compound is null or not app.is_staff(v_compound) then perform app.fail('NOT_FOUND'); end if;
  update public.security_alerts
     set status = p_status,
         resolved_at = case when p_status = 'resolved' then now() end,
         resolved_by = case when p_status = 'resolved' then auth.uid() end
   where id = p_alert_id;
  perform app.audit(v_compound, 'alert.' || p_status::text, 'security_alert', p_alert_id, '{}'::jsonb);
end;
$$;

revoke all on function public.resident_dashboard(), public.guard_dashboard(uuid), public.admin_dashboard(uuid),
  public.respond_to_delivery(uuid, public.delivery_response), public.check_out_visit(uuid),
  public.update_alert(uuid, public.alert_status)
  from public, anon;
grant execute on function public.resident_dashboard(), public.guard_dashboard(uuid), public.admin_dashboard(uuid),
  public.respond_to_delivery(uuid, public.delivery_response), public.check_out_visit(uuid),
  public.update_alert(uuid, public.alert_status)
  to authenticated;

revoke all on function app.visit_thresholds(uuid, public.visit_kind) from public, anon, authenticated;
