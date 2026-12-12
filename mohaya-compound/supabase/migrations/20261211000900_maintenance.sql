-- Mohaya Compound — Phase 6: maintenance requests, assignments, workflow, ratings, technician gate passes.
-- Guards have no access to maintenance tickets. External technicians get an opaque gate pass that the
-- guard scans like any visitor pass (name and villa only).

-- ---------------------------------------------------------------------------
-- Technician gate passes reuse visitor invitations
-- ---------------------------------------------------------------------------
alter type public.invitation_origin add value if not exists 'maintenance';

alter table public.visitor_invitations
  add column if not exists maintenance_request_id uuid references public.maintenance_requests(id) on delete cascade;
create index if not exists invitations_maintenance_idx on public.visitor_invitations (maintenance_request_id)
  where maintenance_request_id is not null;

-- Mobile is required only for resident invitations (technicians may have no mobile on file).
do $$
declare c text;
begin
  select conname into c from pg_constraint
  where conrelid = 'public.visitor_invitations'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%guard_request%visitor_mobile IS NOT NULL%';
  if c is not null then execute format('alter table public.visitor_invitations drop constraint %I', c); end if;
end $$;
alter table public.visitor_invitations
  add constraint invitations_mobile_for_resident check (origin <> 'resident' or visitor_mobile is not null);

-- A guard admitting a technician pass records a maintenance visit linked to the request.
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

  insert into public.access_visits (compound_id, villa_id, kind, invitation_id, maintenance_request_id, visitor_name, checked_in_by, client_request_id)
  values (i.compound_id, i.villa_id,
          case when i.maintenance_request_id is null then 'visitor' else 'maintenance' end::public.visit_kind,
          i.id, i.maintenance_request_id, i.visitor_name, auth.uid(), p_client_request_id)
  returning * into a;
  update public.visitor_invitations set status = 'used', used_at = a.checked_in_at where id = i.id;

  select number into v_villa from public.villas where id = i.villa_id;
  perform app.notify_villa(i.villa_id, 'visitor_arrived',
    jsonb_build_object('villa', v_villa, 'name', split_part(i.visitor_name, ' ', 1)),
    case when i.maintenance_request_id is null then '/resident/visitors' else '/resident/requests/' || i.maintenance_request_id end,
    'visitor-arrived:' || a.id);
  perform app.audit(i.compound_id, 'visitor.checked_in', 'access_visit', a.id,
    jsonb_build_object('villa', v_villa, 'invitation', i.id, 'origin', i.origin));

  return jsonb_build_object('visit_id', a.id, 'visitor_name', i.visitor_name, 'villa_number', v_villa,
                            'checked_in_at', a.checked_in_at);
end;
$$;

-- Residents' visitor lists leave out technician passes (those live on the maintenance request).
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
        where i.villa_id = me.villa_id and i.maintenance_request_id is null
          and not (i.status = 'active' and i.valid_until > now() and i.origin = 'resident')
          and not (i.status = 'pending_approval' and i.valid_until > now())
        order by i.valid_from desc limit 30) x), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function app.mr_overdue(r public.maintenance_requests)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select r.status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')
     and r.created_at < now() - make_interval(hours =>
       coalesce((app.setting(r.compound_id, 'maintenance.overdue_hours', '{}'::jsonb) ->> r.priority::text)::integer,
                case r.priority when 'urgent' then 24 else 72 end))
$$;

create or replace function app.mr_json(r public.maintenance_requests)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'reference', r.reference, 'category', c.code, 'description', r.description,
    'priority', r.priority, 'status', r.status, 'villa_number', v.number,
    'created_at', r.created_at, 'updated_at', r.updated_at,
    'scheduled_at', (select a.scheduled_at from public.maintenance_assignments a where a.request_id = r.id and a.is_current),
    'overdue', app.mr_overdue(r))
  from public.maintenance_categories c, public.villas v
  where c.id = r.category_id and v.id = r.villa_id
$$;

-- Status change + history + notification, in the caller's transaction. Transition validity is enforced
-- by the status trigger (app.status_transitions).
create or replace function app.mr_set_status(p_id uuid, p_to public.maintenance_status, p_note text, p_internal boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
  v_from public.maintenance_status;
  v_villa text;
  v_event public.notification_event;
begin
  select * into r from public.maintenance_requests where id = p_id for update;
  v_from := r.status;
  if v_from = p_to then return; end if;
  if not exists (select 1 from app.status_transitions t
                 where t.machine = 'maintenance' and t.from_status = v_from::text and t.to_status = p_to::text) then
    perform app.fail('INVALID_TRANSITION');
  end if;
  update public.maintenance_requests set status = p_to,
    completed_at = case when p_to = 'completed' then now() when p_to = 'reopened' then null else completed_at end,
    closed_at = case when p_to in ('closed', 'cancelled') then now() else closed_at end
  where id = p_id;
  insert into public.maintenance_history (compound_id, request_id, from_status, to_status, note, is_internal, actor_id)
  values (r.compound_id, r.id, v_from, p_to, nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_internal, false), auth.uid());

  select number into v_villa from public.villas where id = r.villa_id;
  if not coalesce(p_internal, false) and p_to not in ('resident_confirmed', 'reopened')
     and not (p_to = 'cancelled' and app.is_resident_of(r.villa_id)) then
    v_event := case p_to when 'accepted' then 'maintenance_accepted' when 'scheduled' then 'maintenance_scheduled'
                         when 'completed' then 'maintenance_completed' else 'maintenance_updated' end;
    perform app.notify_villa(r.villa_id, v_event,
      jsonb_build_object('villa', v_villa, 'reference', r.reference, 'status', p_to),
      '/resident/requests/' || r.id, 'maintenance:' || r.id || ':' || p_to || ':' || extract(epoch from clock_timestamp())::text);
  end if;
  if p_to in ('reopened', 'cancelled', 'resident_confirmed') and app.is_resident_of(r.villa_id) then
    perform app.notify_role(r.compound_id, 'ADMIN', 'maintenance_updated',
      jsonb_build_object('villa', v_villa, 'reference', r.reference, 'status', p_to),
      '/admin/maintenance/' || r.id, 'maintenance:' || r.id || ':' || p_to || ':' || extract(epoch from clock_timestamp())::text);
  end if;
  perform app.audit(r.compound_id, 'maintenance.status', 'maintenance_request', r.id,
    jsonb_build_object('from', v_from, 'to', p_to));
end;
$$;

-- ---------------------------------------------------------------------------
-- Resident
-- ---------------------------------------------------------------------------
create or replace function public.my_maintenance_requests()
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
  return coalesce((
    select jsonb_agg(app.mr_json(r) order by r.created_at desc)
    from (select * from public.maintenance_requests where villa_id = me.villa_id order by created_at desc limit 100) r
  ), '[]'::jsonb);
end;
$$;

create or replace function public.create_maintenance_request(
  p_category text, p_description text, p_priority public.maintenance_priority,
  p_preferred_at timestamptz default null, p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  me record;
  r public.maintenance_requests;
  v_cat public.maintenance_categories;
  v_profile public.profiles;
  v_desc text := btrim(coalesce(p_description, ''));
begin
  select * into me from app.my_resident_villa();
  if me.villa_id is null then perform app.fail('FORBIDDEN'); end if;

  if p_client_request_id is not null then
    select * into r from public.maintenance_requests where client_request_id = p_client_request_id;
    if r.id is not null then
      if r.requested_by <> auth.uid() then perform app.fail('FORBIDDEN'); end if;
      return jsonb_build_object('id', r.id, 'reference', r.reference);
    end if;
  end if;

  select * into v_cat from public.maintenance_categories where code = p_category and is_active;
  if v_cat.id is null then perform app.fail('CATEGORY_NOT_FOUND'); end if;
  if length(v_desc) < 5 or length(v_desc) > 1000 then perform app.fail('DESCRIPTION_TOO_SHORT'); end if;
  if p_preferred_at is not null and (p_preferred_at < now() - interval '1 hour' or p_preferred_at > now() + interval '60 days') then
    perform app.fail('INVALID_APPOINTMENT');
  end if;
  -- Simple abuse guard: at most 10 open requests per villa.
  if (select count(*) from public.maintenance_requests
      where villa_id = me.villa_id and status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')) >= 10 then
    perform app.fail('TOO_MANY_OPEN');
  end if;

  select * into v_profile from public.profiles where id = auth.uid();
  insert into public.maintenance_requests (compound_id, villa_id, reference, category_id, description, priority, preferred_at,
                                           requested_by, contact_name, contact_mobile, client_request_id)
  values (me.compound_id, me.villa_id,
          'MR-' || to_char(now() at time zone 'Asia/Riyadh', 'YYYY') || '-' || lpad(nextval('public.maintenance_reference_seq')::text, 5, '0'),
          v_cat.id, v_desc, coalesce(p_priority, 'normal'), p_preferred_at, auth.uid(), v_profile.full_name, v_profile.mobile,
          p_client_request_id)
  returning * into r;
  insert into public.maintenance_history (compound_id, request_id, from_status, to_status, actor_id)
  values (r.compound_id, r.id, null, 'submitted', auth.uid());

  perform app.notify_role(me.compound_id, 'ADMIN', 'maintenance_created',
    jsonb_build_object('villa', me.villa_number, 'reference', r.reference, 'category', v_cat.code, 'priority', r.priority),
    '/admin/maintenance/' || r.id, 'maintenance-created:' || r.id);
  perform app.audit(me.compound_id, 'maintenance.created', 'maintenance_request', r.id,
    jsonb_build_object('villa', me.villa_number, 'category', v_cat.code, 'priority', r.priority));
  return jsonb_build_object('id', r.id, 'reference', r.reference);
end;
$$;

create or replace function public.add_maintenance_attachment(p_request_id uuid, p_path text, p_mime text, p_size integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
begin
  select * into r from public.maintenance_requests where id = p_request_id;
  if r.id is null or not app.is_resident_of(r.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if p_path is null or split_part(p_path, '/', 1) <> r.compound_id::text or split_part(p_path, '/', 2) <> r.id::text then
    perform app.fail('INVALID_PATH');
  end if;
  if (select count(*) from public.maintenance_attachments where request_id = r.id) >= 3 then perform app.fail('TOO_MANY_PHOTOS'); end if;
  insert into public.maintenance_attachments (compound_id, request_id, storage_path, mime_type, size_bytes, uploaded_by)
  values (r.compound_id, r.id, p_path, p_mime, p_size, auth.uid());
end;
$$;

-- Detail for the resident of the villa or an admin. Internal notes and technician mobiles are admin-only.
create or replace function public.maintenance_request_detail(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
  v_admin boolean;
  v_resident boolean;
  v_allowed text[];
  t public.maintenance_technicians;
  v_pass public.visitor_invitations;
begin
  select * into r from public.maintenance_requests where id = p_id;
  if r.id is null then perform app.fail('NOT_FOUND'); end if;
  v_admin := app.is_admin(r.compound_id);
  v_resident := app.is_resident_of(r.villa_id);
  if not (v_admin or v_resident) then perform app.fail('NOT_FOUND'); end if;

  select tt.* into t from public.maintenance_assignments a join public.maintenance_technicians tt on tt.id = a.technician_id
  where a.request_id = r.id and a.is_current;
  select * into v_pass from public.visitor_invitations
  where maintenance_request_id = r.id and status = 'active' and valid_until > now() order by created_at desc limit 1;

  if v_admin then
    select array_agg(to_status) into v_allowed from app.status_transitions
    where machine = 'maintenance' and from_status = r.status::text and to_status <> 'resident_confirmed';
  else
    v_allowed := array_remove(array[
      case when r.status in ('submitted', 'accepted') then 'cancelled' end,
      case when r.status = 'completed' then 'resident_confirmed' end,
      case when r.status = 'completed' then 'reopened' end], null);
  end if;

  return app.mr_json(r) || jsonb_build_object(
    'preferred_at', r.preferred_at,
    'contact_name', r.contact_name,
    'contact_mobile', case when v_admin then r.contact_mobile end,
    'rating', r.rating, 'rating_comment', r.rating_comment,
    'technician', case when t.id is null then null else jsonb_build_object(
      'id', t.id, 'full_name', t.full_name, 'mobile', case when v_admin then t.mobile end, 'is_external', t.is_external) end,
    'pass_issued', v_pass.id is not null,
    'pass_token', case when v_admin and v_pass.id is not null then app.pass_token(v_pass.id) end,
    'allowed', to_jsonb(coalesce(v_allowed, '{}'::text[])),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'from_status', h.from_status, 'to_status', h.to_status, 'note', h.note, 'is_internal', h.is_internal,
        'actor_name', case when v_admin or h.actor_id = auth.uid() or h.actor_id = r.requested_by then p.full_name end,
        'created_at', h.created_at) order by h.created_at, h.id)
      from public.maintenance_history h left join public.profiles p on p.id = h.actor_id
      where h.request_id = r.id and (v_admin or not h.is_internal)), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'path', a.storage_path, 'mime_type', a.mime_type) order by a.created_at)
      from public.maintenance_attachments a where a.request_id = r.id), '[]'::jsonb));
end;
$$;

create or replace function public.resident_maintenance_action(p_id uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
begin
  select * into r from public.maintenance_requests where id = p_id for update;
  if r.id is null or not app.is_resident_of(r.villa_id) then perform app.fail('NOT_FOUND'); end if;
  case p_action
    when 'confirm' then
      if r.status <> 'completed' then perform app.fail('INVALID_TRANSITION'); end if;
      perform app.mr_set_status(r.id, 'resident_confirmed', p_note, false);
    when 'reopen' then
      if r.status <> 'completed' then perform app.fail('INVALID_TRANSITION'); end if;
      if length(btrim(coalesce(p_note, ''))) < 3 then perform app.fail('NOTE_REQUIRED'); end if;
      perform app.mr_set_status(r.id, 'reopened', p_note, false);
    when 'cancel' then
      if r.status not in ('submitted', 'accepted') then perform app.fail('INVALID_TRANSITION'); end if;
      perform app.mr_set_status(r.id, 'cancelled', p_note, false);
    else
      perform app.fail('INVALID_ACTION');
  end case;
end;
$$;

create or replace function public.rate_maintenance(p_id uuid, p_rating integer, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
begin
  select * into r from public.maintenance_requests where id = p_id for update;
  if r.id is null or not app.is_resident_of(r.villa_id) then perform app.fail('NOT_FOUND'); end if;
  if r.status not in ('resident_confirmed', 'closed') then perform app.fail('INVALID_TRANSITION'); end if;
  if r.rating is not null then perform app.fail('ALREADY_RATED'); end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then perform app.fail('INVALID_RATING'); end if;
  update public.maintenance_requests
    set rating = p_rating, rating_comment = nullif(left(btrim(coalesce(p_comment, '')), 500), '')
  where id = r.id;
  perform app.audit(r.compound_id, 'maintenance.rated', 'maintenance_request', r.id, jsonb_build_object('rating', p_rating));
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_maintenance_list(p_compound uuid, p_filter text default 'active')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  return coalesce((
    select jsonb_agg(app.mr_json(r) order by (r.priority = 'urgent') desc, r.created_at desc)
    from (
      select * from public.maintenance_requests r
      where r.compound_id = p_compound and case coalesce(p_filter, 'active')
        when 'active' then r.status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')
        when 'new' then r.status in ('submitted', 'reopened')
        when 'urgent' then r.priority = 'urgent' and r.status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')
        when 'overdue' then app.mr_overdue(r)
        when 'done' then r.status in ('completed', 'resident_confirmed', 'closed')
        else true end
      order by r.created_at desc limit 200) r), '[]'::jsonb);
end;
$$;

create or replace function public.update_maintenance_status(p_id uuid, p_to public.maintenance_status, p_note text default null, p_internal boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
begin
  select * into r from public.maintenance_requests where id = p_id;
  if r.id is null or not app.is_admin(r.compound_id) then perform app.fail('NOT_FOUND'); end if;
  if p_to = 'resident_confirmed' then perform app.fail('INVALID_TRANSITION'); end if;
  if p_to in ('assigned', 'scheduled', 'in_progress')
     and not exists (select 1 from public.maintenance_assignments where request_id = r.id and is_current) then
    perform app.fail('NO_TECHNICIAN');
  end if;
  perform app.mr_set_status(r.id, p_to, p_note, p_internal);
  -- A cancelled or closed request no longer needs a gate pass.
  if p_to in ('cancelled', 'closed') then
    update public.visitor_invitations set status = 'cancelled', cancelled_at = now(), decided_by = auth.uid()
    where maintenance_request_id = r.id and status = 'active';
  end if;
end;
$$;

create or replace function public.add_maintenance_note(p_id uuid, p_note text, p_internal boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
  v_note text := btrim(coalesce(p_note, ''));
begin
  select * into r from public.maintenance_requests where id = p_id;
  if r.id is null or not app.is_admin(r.compound_id) then perform app.fail('NOT_FOUND'); end if;
  if length(v_note) < 2 or length(v_note) > 1000 then perform app.fail('NOTE_REQUIRED'); end if;
  insert into public.maintenance_history (compound_id, request_id, from_status, to_status, note, is_internal, actor_id)
  values (r.compound_id, r.id, r.status, r.status, v_note, coalesce(p_internal, false), auth.uid());
  if not coalesce(p_internal, false) then
    perform app.notify_villa(r.villa_id, 'maintenance_updated',
      jsonb_build_object('reference', r.reference), '/resident/requests/' || r.id,
      'maintenance-note:' || r.id || ':' || extract(epoch from clock_timestamp())::text);
  end if;
end;
$$;

create or replace function public.assign_maintenance(p_id uuid, p_technician_id uuid, p_scheduled_at timestamptz default null, p_issue_pass boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.maintenance_requests;
  t public.maintenance_technicians;
  v_from timestamptz;
  v_until timestamptz;
  v_inv uuid := gen_random_uuid();
  v_token text;
begin
  select * into r from public.maintenance_requests where id = p_id for update;
  if r.id is null or not app.is_admin(r.compound_id) then perform app.fail('NOT_FOUND'); end if;
  select * into t from public.maintenance_technicians where id = p_technician_id and compound_id = r.compound_id and is_active;
  if t.id is null then perform app.fail('TECHNICIAN_NOT_FOUND'); end if;
  if p_scheduled_at is not null and (p_scheduled_at < now() - interval '1 hour' or p_scheduled_at > now() + interval '60 days') then
    perform app.fail('INVALID_APPOINTMENT');
  end if;

  if r.status in ('submitted') then perform app.mr_set_status(r.id, 'accepted', null, false); end if;
  if r.status in ('completed', 'resident_confirmed', 'closed', 'cancelled', 'in_progress') then perform app.fail('INVALID_TRANSITION'); end if;

  update public.maintenance_assignments set is_current = false where request_id = r.id and is_current;
  insert into public.maintenance_assignments (compound_id, request_id, technician_id, scheduled_at, assigned_by)
  values (r.compound_id, r.id, t.id, p_scheduled_at, auth.uid());

  select status into r.status from public.maintenance_requests where id = r.id;
  if r.status <> 'assigned' and r.status <> 'scheduled' then
    perform app.mr_set_status(r.id, 'assigned', t.full_name, false);
  elsif r.status = 'scheduled' and p_scheduled_at is null then
    perform app.mr_set_status(r.id, 'assigned', t.full_name, false);
  end if;
  if p_scheduled_at is not null then
    if r.status = 'scheduled' then
      insert into public.maintenance_history (compound_id, request_id, from_status, to_status, note, actor_id)
      values (r.compound_id, r.id, 'scheduled', 'scheduled', t.full_name, auth.uid());
      perform app.notify_villa(r.villa_id, 'maintenance_scheduled', jsonb_build_object('reference', r.reference),
        '/resident/requests/' || r.id, 'maintenance-resched:' || r.id || ':' || extract(epoch from clock_timestamp())::text);
    else
      perform app.mr_set_status(r.id, 'scheduled', null, false);
    end if;
  end if;

  -- Gate pass: replace any earlier pass for this request.
  update public.visitor_invitations set status = 'cancelled', cancelled_at = now(), decided_by = auth.uid()
  where maintenance_request_id = r.id and status = 'active';
  if coalesce(p_issue_pass, false) and t.is_external then
    v_from := coalesce(p_scheduled_at, now());
    v_until := v_from + interval '8 hours';
    if v_from < now() then v_from := now(); end if;
    insert into public.visitor_invitations (id, compound_id, villa_id, created_by, origin, visitor_name, visitor_mobile,
                                            valid_from, valid_until, token_hash, status, maintenance_request_id)
    values (v_inv, r.compound_id, r.villa_id, auth.uid(), 'maintenance', t.full_name, null,
            v_from, v_until, app.token_hash(app.pass_token(v_inv)), 'active', r.id);
    v_token := app.pass_token(v_inv);
  end if;

  perform app.audit(r.compound_id, 'maintenance.assigned', 'maintenance_request', r.id,
    jsonb_build_object('technician', t.id, 'scheduled', p_scheduled_at is not null, 'pass', v_token is not null));
  return jsonb_build_object('pass_token', v_token);
end;
$$;

create or replace function public.list_technicians(p_compound uuid)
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
      'id', t.id, 'full_name', t.full_name, 'mobile', t.mobile, 'category', c.code, 'is_external', t.is_external,
      'is_active', t.is_active,
      'open_jobs', (select count(*) from public.maintenance_assignments a join public.maintenance_requests r on r.id = a.request_id
                    where a.technician_id = t.id and a.is_current
                      and r.status not in ('completed', 'resident_confirmed', 'closed', 'cancelled')))
      order by t.is_active desc, t.full_name)
    from public.maintenance_technicians t left join public.maintenance_categories c on c.id = t.category_id
    where t.compound_id = p_compound), '[]'::jsonb);
end;
$$;

create or replace function public.save_technician(
  p_compound uuid, p_id uuid, p_full_name text, p_mobile text, p_category text, p_is_external boolean, p_is_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cat uuid;
  v_id uuid;
  v_name text := btrim(coalesce(p_full_name, ''));
begin
  if not app.is_admin(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if length(v_name) < 2 or length(v_name) > 120 then perform app.fail('NAME_TOO_SHORT'); end if;
  if p_mobile is not null and p_mobile !~ '^\+9665[0-9]{8}$' then perform app.fail('INVALID_MOBILE'); end if;
  if p_category is not null then
    select id into v_cat from public.maintenance_categories where code = p_category;
    if v_cat is null then perform app.fail('CATEGORY_NOT_FOUND'); end if;
  end if;
  if p_id is null then
    insert into public.maintenance_technicians (compound_id, full_name, mobile, category_id, is_external, is_active)
    values (p_compound, v_name, p_mobile, v_cat, coalesce(p_is_external, false), coalesce(p_is_active, true))
    returning id into v_id;
  else
    update public.maintenance_technicians
      set full_name = v_name, mobile = p_mobile, category_id = v_cat,
          is_external = coalesce(p_is_external, false), is_active = coalesce(p_is_active, true)
    where id = p_id and compound_id = p_compound
    returning id into v_id;
    if v_id is null then perform app.fail('NOT_FOUND'); end if;
  end if;
  perform app.audit(p_compound, 'technician.saved', 'maintenance_technician', v_id, '{}'::jsonb);
  return jsonb_build_object('id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Photo storage (Supabase only): private bucket, path = compound/request/file.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    execute $p$insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('maintenance', 'maintenance', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
      on conflict (id) do nothing$p$;

    execute $p$drop policy if exists maintenance_photos_insert on storage.objects$p$;
    execute $p$create policy maintenance_photos_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'maintenance' and exists (
        select 1 from public.maintenance_requests r
        where r.id::text = (storage.foldername(name))[2] and r.compound_id::text = (storage.foldername(name))[1]
          and app.is_resident_of(r.villa_id)))$p$;
    execute $p$drop policy if exists maintenance_photos_read on storage.objects$p$;
    execute $p$create policy maintenance_photos_read on storage.objects for select to authenticated
      using (bucket_id = 'maintenance' and exists (
        select 1 from public.maintenance_requests r
        where r.id::text = (storage.foldername(name))[2]
          and (app.is_resident_of(r.villa_id) or app.is_admin(r.compound_id))))$p$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function app.mr_overdue(public.maintenance_requests), app.mr_json(public.maintenance_requests),
  app.mr_set_status(uuid, public.maintenance_status, text, boolean)
  from public, anon, authenticated;

revoke all on function public.my_maintenance_requests(),
  public.create_maintenance_request(text, text, public.maintenance_priority, timestamptz, uuid),
  public.add_maintenance_attachment(uuid, text, text, integer), public.maintenance_request_detail(uuid),
  public.resident_maintenance_action(uuid, text, text), public.rate_maintenance(uuid, integer, text),
  public.admin_maintenance_list(uuid, text), public.update_maintenance_status(uuid, public.maintenance_status, text, boolean),
  public.add_maintenance_note(uuid, text, boolean), public.assign_maintenance(uuid, uuid, timestamptz, boolean),
  public.list_technicians(uuid), public.save_technician(uuid, uuid, text, text, text, boolean, boolean)
  from public, anon;

grant execute on function public.my_maintenance_requests(),
  public.create_maintenance_request(text, text, public.maintenance_priority, timestamptz, uuid),
  public.add_maintenance_attachment(uuid, text, text, integer), public.maintenance_request_detail(uuid),
  public.resident_maintenance_action(uuid, text, text), public.rate_maintenance(uuid, integer, text),
  public.admin_maintenance_list(uuid, text), public.update_maintenance_status(uuid, public.maintenance_status, text, boolean),
  public.add_maintenance_note(uuid, text, boolean), public.assign_maintenance(uuid, uuid, timestamptz, boolean),
  public.list_technicians(uuid), public.save_technician(uuid, uuid, text, text, text, boolean, boolean)
  to authenticated;
