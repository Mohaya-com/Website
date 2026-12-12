-- Phase 8: admin reports, logs and CSV export.
-- Admin-only (app.is_admin: ADMIN role + MFA). Reports never include mobile numbers or identity data.
-- Dates are Riyadh calendar days (inclusive); storage stays UTC.

create or replace function app.riyadh_range(p_from date, p_to date)
returns table (from_ts timestamptz, to_ts timestamptz)
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from then perform app.fail('INVALID_RANGE'); end if;
  if p_to - p_from > 366 then perform app.fail('RANGE_TOO_LONG'); end if;
  from_ts := p_from::timestamp at time zone 'Asia/Riyadh';
  to_ts := (p_to + 1)::timestamp at time zone 'Asia/Riyadh';
  return next;
end;
$$;

-- Visit rows with derived fields, shared by the log, the report and the export.
create or replace function app.visit_rows(p_compound uuid, p_from timestamptz, p_to timestamptz)
returns table (
  id uuid, kind public.visit_kind, visitor_name text, villa_number text, status public.visit_status,
  checked_in_at timestamptz, checked_out_at timestamptz, minutes integer, overdue boolean,
  guard_name text, response public.delivery_response
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.kind, a.visitor_name, v.number, a.status, a.checked_in_at, a.checked_out_at,
         coalesce(a.duration_minutes, floor(extract(epoch from (now() - a.checked_in_at)) / 60)::integer),
         (a.overdue_at is not null
          or coalesce(a.duration_minutes, floor(extract(epoch from (now() - a.checked_in_at)) / 60)::integer) >= t.escalation),
         g.full_name, dc.response
  from public.access_visits a
  join public.villas v on v.id = a.villa_id
  cross join lateral app.visit_thresholds(a.compound_id, a.kind) t
  left join public.profiles g on g.id = a.checked_in_by
  left join public.delivery_confirmations dc on dc.visit_id = a.id
  where a.compound_id = p_compound and a.checked_in_at >= p_from and a.checked_in_at < p_to
$$;

-- ---------------------------------------------------------------------------
-- Report: KPIs, daily series, hourly pattern, maintenance breakdown.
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

  with visits as (select * from app.visit_rows(p_compound, r.from_ts, r.to_ts)),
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
    'kpis', jsonb_build_object(
      'visitors', (select count(*) from visits where kind = 'visitor'),
      'deliveries', (select count(*) from visits where kind = 'delivery'),
      'technicians', (select count(*) from visits where kind = 'maintenance'),
      'overdue', (select count(*) from visits where overdue),
      'avg_delivery_minutes', (select round(avg(minutes)::numeric, 1) from visits where kind = 'delivery' and status = 'exited'),
      'avg_visit_minutes', (select round(avg(minutes)::numeric, 0) from visits where kind = 'visitor' and status = 'exited'),
      'deliveries_not_confirmed', (select count(*) from visits where kind = 'delivery' and response is null and status = 'exited'),
      'alerts', (select count(*) from al),
      'alerts_open', (select count(*) from al where status <> 'resolved'),
      'maintenance_created', (select count(*) from mr),
      'maintenance_completed', (select count(*) from mr where done_at is not null),
      'maintenance_urgent', (select count(*) from mr where priority = 'urgent'),
      'avg_resolution_hours', (select round((avg(extract(epoch from (done_at - created_at))) / 3600)::numeric, 1) from mr where done_at is not null),
      'satisfaction', (select round(avg(rating)::numeric, 1) from mr where rating is not null),
      'ratings', (select count(*) from mr where rating is not null)),
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', d.d,
        'visitor', (select count(*) from visits x where x.kind = 'visitor' and (x.checked_in_at at time zone 'Asia/Riyadh')::date = d.d),
        'delivery', (select count(*) from visits x where x.kind = 'delivery' and (x.checked_in_at at time zone 'Asia/Riyadh')::date = d.d),
        'maintenance', (select count(*) from visits x where x.kind = 'maintenance' and (x.checked_in_at at time zone 'Asia/Riyadh')::date = d.d))
        order by d.d) from days d),
    'hourly', (select jsonb_agg(coalesce((select count(*) from visits x
        where extract(hour from x.checked_in_at at time zone 'Asia/Riyadh') = h), 0) order by h)
        from generate_series(0, 23) h),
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

-- ---------------------------------------------------------------------------
-- Logs with search, filters and pagination
-- ---------------------------------------------------------------------------
create or replace function public.admin_visits(
  p_compound uuid, p_from date, p_to date,
  p_kinds public.visit_kind[] default null, p_filter text default null, p_search text default null,
  p_limit integer default 25, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v jsonb;
  q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_filter is not null and p_filter not in ('inside', 'exited', 'overdue', 'unconfirmed') then perform app.fail('INVALID_FILTER'); end if;
  select * into r from app.riyadh_range(p_from, p_to);
  with f as (
    select * from app.visit_rows(p_compound, r.from_ts, r.to_ts) x
    where (p_kinds is null or x.kind = any(p_kinds))
      and (p_filter is null
           or (p_filter = 'inside' and x.status = 'inside')
           or (p_filter = 'exited' and x.status = 'exited')
           or (p_filter = 'overdue' and x.overdue)
           or (p_filter = 'unconfirmed' and x.kind = 'delivery' and x.response is null))
      and (q is null or x.villa_number = q or x.visitor_name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%'))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'items', coalesce((select jsonb_agg(to_jsonb(p) order by p.checked_in_at desc) from (
        select * from f order by checked_in_at desc
        limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb))
  into v;
  return v;
end;
$$;

create or replace function public.admin_alerts(
  p_compound uuid, p_from date, p_to date, p_status public.alert_status default null,
  p_limit integer default 25, p_offset integer default 0)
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
  with f as (
    select s.id, s.kind, s.status, s.created_at, s.resolved_at, v.number villa_number,
           a.visitor_name, a.kind visit_kind, a.checked_in_at, rb.full_name resolved_by_name
    from public.security_alerts s
    left join public.villas v on v.id = s.villa_id
    left join public.access_visits a on a.id = s.visit_id
    left join public.profiles rb on rb.id = s.resolved_by
    where s.compound_id = p_compound and s.created_at >= r.from_ts and s.created_at < r.to_ts
      and (p_status is null or s.status = p_status))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'open', (select count(*) from public.security_alerts where compound_id = p_compound and status = 'open'),
    'items', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from (
        select * from f order by created_at desc
        limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb))
  into v;
  return v;
end;
$$;

-- Audit log viewer. Details are reduced to safe keys; identity-related keys never leave the database.
create or replace function app.safe_details(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(coalesce(p, '{}'::jsonb))
  where key !~* '(national|identity|id_number|iqama|hmac|cipher|mobile|phone|token|secret|password)'
$$;

create or replace function public.admin_audit(
  p_compound uuid, p_from date, p_to date, p_area text default null,
  p_limit integer default 50, p_offset integer default 0)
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
  if p_area is not null and p_area !~ '^[a-z_]{2,30}$' then perform app.fail('INVALID_FILTER'); end if;
  select * into r from app.riyadh_range(p_from, p_to);
  with f as (
    select l.seq, l.action, l.entity_type, l.entity_id, app.safe_details(l.details) details, l.created_at,
           p.full_name actor_name
    from public.audit_logs l left join public.profiles p on p.id = l.actor_id
    where l.compound_id = p_compound and l.created_at >= r.from_ts and l.created_at < r.to_ts
      and (p_area is null or split_part(l.action, '.', 1) = p_area))
  select jsonb_build_object(
    'total', (select count(*) from f),
    'items', coalesce((select jsonb_agg(to_jsonb(p) order by p.seq desc) from (
        select * from f order by seq desc
        limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb))
  into v;
  return v;
end;
$$;

-- Chain integrity for the audit page: null = intact, otherwise the first broken sequence number.
create or replace function public.admin_audit_integrity(p_compound uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return jsonb_build_object('broken_at', public.verify_audit_chain(),
    'entries', (select count(*) from public.audit_logs where compound_id = p_compound),
    'checked_at', now());
end;
$$;

-- ---------------------------------------------------------------------------
-- CSV export: rows for a dataset (max 5000), and every export is audited.
-- Columns are fixed here, so mobile numbers and identity data can never be exported.
-- ---------------------------------------------------------------------------
create or replace function public.admin_export(p_compound uuid, p_dataset text, p_from date, p_to date, p_filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_rows jsonb;
  v_count integer;
  v_kinds public.visit_kind[];
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  select * into r from app.riyadh_range(p_from, p_to);

  if p_dataset = 'visits' then
    v_kinds := nullif(string_to_array(coalesce(p_filters->>'kinds', ''), ','), '{}')::public.visit_kind[];
    select coalesce(jsonb_agg(jsonb_build_object(
        'checked_in_at', x.checked_in_at, 'checked_out_at', x.checked_out_at, 'kind', x.kind,
        'visitor_name', x.visitor_name, 'villa', x.villa_number, 'status', x.status,
        'minutes', x.minutes, 'overdue', x.overdue, 'delivery_response', x.response, 'guard', x.guard_name)
        order by x.checked_in_at), '[]'::jsonb)
      into v_rows
      from (select * from app.visit_rows(p_compound, r.from_ts, r.to_ts) y
            where v_kinds is null or y.kind = any(v_kinds) order by y.checked_in_at limit 5000) x;
  elsif p_dataset = 'maintenance' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'reference', m.reference, 'created_at', m.created_at, 'category', c.code, 'priority', m.priority,
        'status', m.status, 'villa', v.number, 'rating', m.rating) order by m.created_at), '[]'::jsonb)
      into v_rows
      from (select * from public.maintenance_requests where compound_id = p_compound
              and created_at >= r.from_ts and created_at < r.to_ts order by created_at limit 5000) m
      join public.maintenance_categories c on c.id = m.category_id
      join public.villas v on v.id = m.villa_id;
  elsif p_dataset = 'alerts' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'created_at', s.created_at, 'kind', s.kind, 'status', s.status, 'villa', v.number, 'resolved_at', s.resolved_at)
        order by s.created_at), '[]'::jsonb)
      into v_rows
      from (select * from public.security_alerts where compound_id = p_compound
              and created_at >= r.from_ts and created_at < r.to_ts order by created_at limit 5000) s
      left join public.villas v on v.id = s.villa_id;
  elsif p_dataset = 'audit' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'seq', l.seq, 'created_at', l.created_at, 'action', l.action, 'entity_type', l.entity_type,
        'actor', p.full_name) order by l.seq), '[]'::jsonb)
      into v_rows
      from (select * from public.audit_logs where compound_id = p_compound
              and created_at >= r.from_ts and created_at < r.to_ts order by seq limit 5000) l
      left join public.profiles p on p.id = l.actor_id;
  else
    perform app.fail('INVALID_DATASET');
  end if;

  v_count := jsonb_array_length(v_rows);
  perform app.audit(p_compound, 'report.export', 'report', null,
    jsonb_build_object('dataset', p_dataset, 'from', p_from, 'to', p_to, 'rows', v_count));
  return jsonb_build_object('rows', v_rows, 'truncated', v_count >= 5000);
end;
$$;

revoke all on function app.riyadh_range(date, date), app.visit_rows(uuid, timestamptz, timestamptz), app.safe_details(jsonb)
  from public, anon, authenticated;
revoke all on function public.admin_report(uuid, date, date),
  public.admin_visits(uuid, date, date, public.visit_kind[], text, text, integer, integer),
  public.admin_alerts(uuid, date, date, public.alert_status, integer, integer),
  public.admin_audit(uuid, date, date, text, integer, integer),
  public.admin_audit_integrity(uuid),
  public.admin_export(uuid, text, date, date, jsonb) from public, anon;
grant execute on function public.admin_report(uuid, date, date),
  public.admin_visits(uuid, date, date, public.visit_kind[], text, text, integer, integer),
  public.admin_alerts(uuid, date, date, public.alert_status, integer, integer),
  public.admin_audit(uuid, date, date, text, integer, integer),
  public.admin_audit_integrity(uuid),
  public.admin_export(uuid, text, date, date, jsonb) to authenticated;

create index if not exists visits_compound_checkin_idx on public.access_visits (compound_id, checked_in_at desc);
create index if not exists maintenance_compound_created_idx on public.maintenance_requests (compound_id, created_at desc);
