-- Resident profile: record self-service password changes in the audit log.
-- Called only by the change-password Edge Function (service role) after the current password was verified.
create or replace function public.log_password_change(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_compound uuid;
begin
  select m.compound_id into v_compound from public.compound_memberships m where m.profile_id = p_user limit 1;
  if v_compound is null then perform app.fail('NOT_FOUND'); end if;
  perform app.audit(v_compound, 'account.password_changed', 'profile', p_user, '{}'::jsonb);
end;
$$;

revoke all on function public.log_password_change(uuid) from public, anon, authenticated;
grant execute on function public.log_password_change(uuid) to service_role;
