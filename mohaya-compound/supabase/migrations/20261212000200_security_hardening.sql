-- Security audit follow-up (2026-12-12).
-- 1. Internal app.* helpers that only triggers / cron call no longer carry the default PUBLIC execute grant.
--    (The app schema isn't exposed by the API, so this is defence in depth.)
-- 2. add_maintenance_attachment checks the file type and size itself, matching the storage bucket rules.

revoke execute on function app.kick_push_dispatch() from public, anon, authenticated;
revoke execute on function app.prune_outbox() from public, anon, authenticated;
revoke execute on function app.outbox_after_insert() from public, anon, authenticated;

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
  if p_mime is null or p_mime not in ('image/jpeg', 'image/png', 'image/webp') then perform app.fail('INVALID_FILE'); end if;
  if p_size is null or p_size < 1 or p_size > 5242880 then perform app.fail('INVALID_FILE'); end if;
  if (select count(*) from public.maintenance_attachments where request_id = r.id) >= 3 then perform app.fail('TOO_MANY_PHOTOS'); end if;
  insert into public.maintenance_attachments (compound_id, request_id, storage_path, mime_type, size_bytes, uploaded_by)
  values (r.compound_id, r.id, p_path, p_mime, p_size, auth.uid());
end;
$$;
