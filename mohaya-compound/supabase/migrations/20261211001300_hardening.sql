-- Phase 9 hardening: enforce the data-retention settings and add defence in depth.

-- Internal tables are not exposed (no grants), but RLS without policies makes that explicit.
alter table app.secrets enable row level security;
alter table app.status_transitions enable row level security;

-- ---------------------------------------------------------------------------
-- Data retention (settings key 'retention.days', edited on the admin Settings page).
--  * visits:      finished entry/exit records (and their delivery confirmations) older than N days are
--                 deleted; alerts keep their row but lose the link. Visitors still inside are never touched.
--                 Expired/used invitations older than N days that no visit refers to are deleted too.
--  * identity_after_last_visit: identity fields (HMAC, ciphertext, last 4, expiry) and mobile of visitor
--                 profiles not seen for N days are erased; the name stays for the remaining history.
--  * notifications: in-app notifications older than N days are deleted (the outbox cascades).
-- The audit log is append-only and is not pruned here; its entries carry no identity data.
-- ---------------------------------------------------------------------------
create or replace function app.apply_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  r jsonb;
  v_visits integer;
  v_invites integer;
  v_identity integer;
  v_notes integer;
  v_all jsonb := '[]'::jsonb;
begin
  for c in select id from public.compounds loop
    r := app.setting(c.id, 'retention.days', '{"visits":365,"identity_after_last_visit":90,"notifications":90}'::jsonb);

    delete from public.access_visits
     where compound_id = c.id and status = 'exited'
       and coalesce(checked_out_at, checked_in_at) < now() - make_interval(days => greatest((r->>'visits')::integer, 30));
    get diagnostics v_visits = row_count;

    delete from public.visitor_invitations i
     where i.compound_id = c.id and i.status in ('used', 'expired', 'cancelled', 'declined')
       and i.valid_until < now() - make_interval(days => greatest((r->>'visits')::integer, 30))
       and not exists (select 1 from public.access_visits a where a.invitation_id = i.id);
    get diagnostics v_invites = row_count;

    update public.visitor_profiles
       set id_hmac = null, id_cipher = null, id_last4 = null, id_expiry = null, mobile = null
     where compound_id = c.id
       and coalesce(last_visit_at, created_at) < now() - make_interval(days => greatest((r->>'identity_after_last_visit')::integer, 1))
       and (id_hmac is not null or id_cipher is not null or id_last4 is not null or id_expiry is not null or mobile is not null)
       and not exists (select 1 from public.access_visits a where a.visitor_profile_id = visitor_profiles.id and a.status = 'inside');
    get diagnostics v_identity = row_count;

    delete from public.notifications
     where compound_id = c.id and created_at < now() - make_interval(days => greatest((r->>'notifications')::integer, 7));
    get diagnostics v_notes = row_count;

    if v_visits + v_invites + v_identity + v_notes > 0 then
      perform app.audit(c.id, 'retention.applied', 'compound', c.id, jsonb_build_object(
        'visits', v_visits, 'invitations', v_invites, 'identities_erased', v_identity, 'notifications', v_notes));
    end if;
    v_all := v_all || jsonb_build_object('compound', c.id, 'visits', v_visits, 'invitations', v_invites,
                                         'identities_erased', v_identity, 'notifications', v_notes);
  end loop;
  return v_all;
end;
$$;

revoke all on function app.apply_retention() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('mohaya-retention', '41 0 * * *', 'select app.apply_retention()');  -- 03:41 Riyadh
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Performance (Supabase performance advisor, 2026-12-11)
-- ---------------------------------------------------------------------------
-- Evaluate auth.uid() once per statement instead of once per row.
alter policy memberships_self_read on public.compound_memberships using (profile_id = (select auth.uid()));
alter policy categories_read on public.maintenance_categories using ((select auth.uid()) is not null);
alter policy notifications_own_read on public.notifications using (recipient_id = (select auth.uid()));
alter policy profiles_self_read on public.profiles using (id = (select auth.uid()));
alter policy push_own_read on public.push_subscriptions using (profile_id = (select auth.uid()));
alter policy push_own_delete on public.push_subscriptions using (profile_id = (select auth.uid()));
alter policy registrations_self_read on public.resident_registration_requests using (profile_id = (select auth.uid()));

-- Identical to visits_compound_day_idx.
drop index if exists public.visits_compound_checkin_idx;

-- Lookups that had no index: attachments of a request, a visitor's visit history,
-- the retention sweep over notifications, and the outbox cascade when a profile is removed.
create index if not exists maintenance_attachments_request_idx on public.maintenance_attachments (request_id);
create index if not exists visits_visitor_profile_idx on public.access_visits (visitor_profile_id) where visitor_profile_id is not null;
create index if not exists notifications_compound_created_idx on public.notifications (compound_id, created_at);
create index if not exists outbox_recipient_idx on public.notification_outbox (recipient_id);

-- ---------------------------------------------------------------------------
-- admin_report: one aggregation pass instead of a scan per day/hour.
-- Load test (200k synthetic visits): a 365-day report took ~28 s with the per-day subqueries.
-- Output shape is unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.admin_report(p_compound uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v jsonb;
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  select * into r from app.riyadh_range(p_from, p_to);

  with visits as materialized (
    select kind, status, minutes, overdue, response, villa_number,
           (checked_in_at at time zone 'Asia/Riyadh') local_ts
    from app.visit_rows(p_compound, r.from_ts, r.to_ts)),
  vk as (
    select count(*) filter (where kind = 'visitor') visitors,
           count(*) filter (where kind = 'delivery') deliveries,
           count(*) filter (where kind = 'maintenance') technicians,
           count(*) filter (where overdue) overdue,
           round(avg(minutes) filter (where kind = 'delivery' and status = 'exited')::numeric, 1) avg_delivery,
           round(avg(minutes) filter (where kind = 'visitor' and status = 'exited')::numeric, 0) avg_visit,
           count(*) filter (where kind = 'delivery' and response is null and status = 'exited') not_confirmed
    from visits),
  per_day as (
    select local_ts::date d,
           count(*) filter (where kind = 'visitor') visitor,
           count(*) filter (where kind = 'delivery') delivery,
           count(*) filter (where kind = 'maintenance') maintenance
    from visits group by 1),
  per_hour as (select extract(hour from local_ts)::integer h, count(*) n from visits group by 1),
  days as (select generate_series(p_from, p_to, interval '1 day')::date d),
  mr as (
    select m.*, c.code category,
           (select min(h.created_at) from public.maintenance_history h
             where h.request_id = m.id and h.to_status = 'completed') done_at
    from public.maintenance_requests m join public.maintenance_categories c on c.id = m.category_id
    where m.compound_id = p_compound and m.created_at >= r.from_ts and m.created_at < r.to_ts),
  al as (
    select * from public.security_alerts
    where compound_id = p_compound and created_at >= r.from_ts and created_at < r.to_ts)
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'kpis', (select jsonb_build_object(
      'visitors', vk.visitors,
      'deliveries', vk.deliveries,
      'technicians', vk.technicians,
      'overdue', vk.overdue,
      'avg_delivery_minutes', vk.avg_delivery,
      'avg_visit_minutes', vk.avg_visit,
      'deliveries_not_confirmed', vk.not_confirmed,
      'alerts', (select count(*) from al),
      'alerts_open', (select count(*) from al where status <> 'resolved'),
      'maintenance_created', (select count(*) from mr),
      'maintenance_completed', (select count(*) from mr where done_at is not null),
      'maintenance_urgent', (select count(*) from mr where priority = 'urgent'),
      'avg_resolution_hours', (select round((avg(extract(epoch from (done_at - created_at))) / 3600)::numeric, 1) from mr where done_at is not null),
      'satisfaction', (select round(avg(rating)::numeric, 1) from mr where rating is not null),
      'ratings', (select count(*) from mr where rating is not null)) from vk),
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', d.d,
        'visitor', coalesce(p.visitor, 0),
        'delivery', coalesce(p.delivery, 0),
        'maintenance', coalesce(p.maintenance, 0))
        order by d.d) from days d left join per_day p on p.d = d.d),
    'hourly', (select jsonb_agg(coalesce(ph.n, 0) order by h.h)
        from generate_series(0, 23) h(h) left join per_hour ph on ph.h = h.h),
    'maintenance_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'count', n) order by n desc, category)
        from (select category, count(*) n from mr group by category) s), '[]'::jsonb),
    'maintenance_by_status', coalesce((select jsonb_object_agg(status, n)
        from (select status, count(*) n from mr group by status) s), '{}'::jsonb),
    'alerts_by_kind', coalesce((select jsonb_object_agg(kind, n)
        from (select kind, count(*) n from al group by kind) s), '{}'::jsonb),
    'top_villas', coalesce((select jsonb_agg(jsonb_build_object('villa', villa_number, 'count', n) order by n desc, villa_number)
        from (select villa_number, count(*) n from visits group by villa_number order by n desc, villa_number limit 5) s), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;
