-- Villa contact lookup for guards, and the compound map link in my_context.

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
        'compound_id', m.compound_id, 'compound_slug', c.slug, 'compound_name_ar', c.name_ar, 'compound_name_en', c.name_en, 'maps_url', c.maps_url,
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

-- Guard enters a villa number and sees who lives there, to call before admitting a visitor.
-- Returns active residents of the villa (primary first). Each lookup is audited.
create or replace function public.guard_villa_contact(p_compound uuid, p_villa text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.villas;
  res jsonb;
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  select * into v from public.villas x
   where x.compound_id = p_compound and x.number = upper(btrim(coalesce(p_villa, ''))) and x.is_active;
  if v.id is null then perform app.fail('VILLA_NOT_FOUND'); end if;

  select coalesce(jsonb_agg(jsonb_build_object('full_name', p.full_name, 'mobile', p.mobile, 'is_primary', m.is_primary)
                   order by m.is_primary desc, p.full_name), '[]'::jsonb)
    into res
    from public.compound_memberships m
    join public.profiles p on p.id = m.profile_id
   where m.villa_id = v.id and m.role = 'RESIDENT' and m.status = 'active' and p.status = 'active';

  perform app.audit(p_compound, 'villa.contact_viewed', 'villa', v.id, jsonb_build_object('villa', v.number));
  return jsonb_build_object('villa_number', v.number, 'residents', res);
end
$$;
revoke all on function public.guard_villa_contact(uuid, text) from public, anon;
grant execute on function public.guard_villa_contact(uuid, text) to authenticated;
