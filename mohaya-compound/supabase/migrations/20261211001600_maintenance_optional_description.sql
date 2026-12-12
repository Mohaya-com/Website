-- Maintenance description becomes optional (owner request): empty allowed, max 1000 characters.
alter table public.maintenance_requests drop constraint if exists maintenance_requests_description_check;
alter table public.maintenance_requests add constraint maintenance_requests_description_check check (length(description) <= 1000);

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
  if length(v_desc) > 1000 then perform app.fail('DESCRIPTION_TOO_LONG'); end if;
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
