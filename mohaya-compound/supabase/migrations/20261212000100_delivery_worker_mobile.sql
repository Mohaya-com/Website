-- Delivery worker registration (owner request 2026-12-12): optional mobile number.
-- The mobile is stored on the visitor profile only; worker_json still never returns it to the guard list.
drop function if exists public.create_delivery_worker(uuid, text, text, text, text, date);

create or replace function public.create_delivery_worker(
  p_compound uuid, p_full_name text,
  p_id_hmac text default null, p_id_cipher text default null, p_id_last4 text default null, p_id_expiry date default null,
  p_mobile text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.visitor_profiles;
  v_mobile text := nullif(btrim(coalesce(p_mobile, '')), '');
begin
  if not app.is_guard(p_compound) then perform app.fail('FORBIDDEN'); end if;
  if p_id_hmac is not null and app.setting(p_compound, 'identity.capture_enabled', 'false'::jsonb) <> 'true'::jsonb then
    perform app.fail('IDENTITY_CAPTURE_DISABLED');
  end if;
  if length(btrim(coalesce(p_full_name, ''))) < 3 then perform app.fail('NAME_TOO_SHORT'); end if;
  if v_mobile is not null and v_mobile !~ '^\+9665[0-9]{8}$' then perform app.fail('INVALID_MOBILE'); end if;

  if p_id_hmac is not null then
    select * into p from public.visitor_profiles v where v.compound_id = p_compound and v.id_hmac = p_id_hmac;
    if p.id is not null then
      if not p.is_delivery_worker or p.id_expiry is distinct from coalesce(p_id_expiry, p.id_expiry)
         or p.mobile is distinct from coalesce(v_mobile, p.mobile) then
        update public.visitor_profiles
           set is_delivery_worker = true, id_expiry = coalesce(p_id_expiry, id_expiry), mobile = coalesce(v_mobile, mobile)
         where id = p.id returning * into p;
      end if;
      return app.worker_json(p);
    end if;
  end if;

  insert into public.visitor_profiles (compound_id, full_name, id_hmac, id_cipher, id_last4, id_expiry, mobile, is_delivery_worker, created_by)
  values (p_compound, btrim(p_full_name), p_id_hmac, p_id_cipher, p_id_last4, p_id_expiry, v_mobile, true, auth.uid())
  returning * into p;
  perform app.audit(p_compound, 'delivery_worker.created', 'visitor_profile', p.id,
                    jsonb_build_object('with_identity', p_id_hmac is not null, 'with_mobile', v_mobile is not null));
  return app.worker_json(p);
end;
$$;

revoke all on function public.create_delivery_worker(uuid, text, text, text, text, date, text) from public, anon, authenticated;
grant execute on function public.create_delivery_worker(uuid, text, text, text, text, date, text) to authenticated;
