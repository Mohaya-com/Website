-- Phase 7: notification center RPCs, realtime, and the Web Push outbox pipeline.
-- Push payloads are generic and localized. They never carry names, ID numbers or other personal data.

-- ---------------------------------------------------------------------------
-- Notification center
-- ---------------------------------------------------------------------------
create or replace function public.my_notifications(p_limit integer default 30, p_before timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'event', n.event, 'params', n.params, 'link', n.link,
        'read_at', n.read_at, 'created_at', n.created_at) order by n.created_at desc)
      from (
        select * from public.notifications
        where recipient_id = auth.uid() and (p_before is null or created_at < p_before)
        order by created_at desc
        limit least(greatest(coalesce(p_limit, 30), 1), 100)
      ) n), '[]'::jsonb),
    'unread', (select count(*) from public.notifications where recipient_id = auth.uid() and read_at is null))
$$;

create or replace function public.unread_notification_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.notifications where recipient_id = auth.uid() and read_at is null
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where profile_id = auth.uid() and endpoint = p_endpoint
$$;

revoke all on function public.my_notifications(integer, timestamptz), public.unread_notification_count(),
  public.delete_push_subscription(text) from public, anon;
grant execute on function public.my_notifications(integer, timestamptz), public.unread_notification_count(),
  public.delete_push_subscription(text) to authenticated;

-- Realtime: RLS (notifications_own_read) limits each subscriber to their own rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Push outbox (service role only)
-- ---------------------------------------------------------------------------
-- Claims due outbox rows and returns what the push sender needs. Rows whose recipient has no
-- push subscription are marked 'skipped' (the in-app notification still exists).
create or replace function public.claim_push_batch(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  update public.notification_outbox o set status = 'skipped', sent_at = now()
  where o.status = 'pending' and o.next_attempt_at <= now()
    and not exists (select 1 from public.push_subscriptions s where s.profile_id = o.recipient_id);

  with due as (
    select o.id from public.notification_outbox o
    where o.status = 'pending' and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked),
  claimed as (
    update public.notification_outbox o
       set attempts = o.attempts + 1,
           next_attempt_at = now() + interval '5 minutes'
      from due where o.id = due.id
    returning o.id, o.notification_id, o.recipient_id, o.attempts)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      'attempts', c.attempts,
      'event', n.event,
      'link', n.link,
      'lang', coalesce(p.preferred_language, 'ar'),
      'subscriptions', (select coalesce(jsonb_agg(jsonb_build_object(
          'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth_secret)), '[]'::jsonb)
        from public.push_subscriptions s where s.profile_id = c.recipient_id))), '[]'::jsonb)
    into v_out
  from claimed c
  join public.notifications n on n.id = c.notification_id
  join public.profiles p on p.id = c.recipient_id;
  return v_out;
end;
$$;

-- Records send results. p_results: [{id, ok, error?, gone?: [endpoint], delivered?: [endpoint]}]
create or replace function public.complete_push_batch(p_results jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    -- expired / unsubscribed endpoints (404/410) are removed
    delete from public.push_subscriptions
    where endpoint in (select jsonb_array_elements_text(coalesce(r->'gone', '[]'::jsonb)));
    update public.push_subscriptions set last_success_at = now()
    where endpoint in (select jsonb_array_elements_text(coalesce(r->'delivered', '[]'::jsonb)));

    if (r->>'ok')::boolean then
      update public.notification_outbox set status = 'sent', sent_at = now(), last_error = null
      where id = (r->>'id')::uuid;
    else
      update public.notification_outbox o set
        last_error = left(coalesce(r->>'error', 'unknown'), 500),
        status = case when o.attempts >= 5 then 'failed'::public.outbox_status else 'pending'::public.outbox_status end,
        -- exponential backoff: 1, 2, 4, 8 minutes
        next_attempt_at = now() + make_interval(mins => power(2, greatest(o.attempts - 1, 0))::int)
      where o.id = (r->>'id')::uuid;
    end if;
  end loop;
end;
$$;

-- Push sender configuration, read by the push-dispatch edge function with the service role.
-- Values live in app.secrets, generated in the backend (never in git).
create or replace function public.push_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_object_agg(key, convert_from(value, 'UTF8'))
  from app.secrets
  where key in ('push_dispatch_secret', 'vapid_public_key', 'vapid_private_key', 'vapid_subject')
$$;

-- VAPID keys are generated inside the push-dispatch function on first run and stored here,
-- so the private key never leaves the backend. First writer wins.
create or replace function public.store_vapid_keys(p_public text, p_private text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into app.secrets (key, value) values
    ('vapid_public_key', convert_to(p_public, 'UTF8')),
    ('vapid_private_key', convert_to(p_private, 'UTF8'))
  on conflict (key) do nothing
$$;

-- The VAPID public key is public by design; the app reads it to subscribe.
create or replace function public.push_public_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select convert_from(value, 'UTF8') from app.secrets where key = 'vapid_public_key'
$$;
revoke all on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;

-- A dispatch secret is created once, inside the database.
insert into app.secrets (key, value)
values ('push_dispatch_secret', convert_to(encode(extensions.gen_random_bytes(32), 'hex'), 'UTF8'))
on conflict (key) do nothing;

revoke all on function public.claim_push_batch(integer), public.complete_push_batch(jsonb), public.push_config(),
  public.store_vapid_keys(text, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.claim_push_batch(integer), public.complete_push_batch(jsonb), public.push_config(), public.store_vapid_keys(text, text) to service_role';
  end if;
end $$;

-- Old outbox rows are housekeeping only.
create or replace function app.prune_outbox()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.notification_outbox
  where status in ('sent', 'skipped', 'failed') and created_at < now() - interval '30 days'
$$;

-- ---------------------------------------------------------------------------
-- Dispatch trigger: pg_net calls the push-dispatch edge function.
-- The function URL is set per environment: insert into app.secrets (key, value) values ('push_dispatch_url', convert_to('<url>', 'UTF8')).
-- ---------------------------------------------------------------------------
create or replace function app.kick_push_dispatch()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then return; end if;
  select convert_from(value, 'UTF8') into v_url from app.secrets where key = 'push_dispatch_url';
  select convert_from(value, 'UTF8') into v_secret from app.secrets where key = 'push_dispatch_secret';
  if v_url is null or v_secret is null then return; end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := jsonb_build_object(''Content-Type'', ''application/json'', ''x-dispatch-secret'', $2), timeout_milliseconds := 10000)'
    using v_url, v_secret;
end;
$$;

create or replace function app.outbox_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from new_rows r join public.push_subscriptions s on s.profile_id = r.recipient_id) then
    perform app.kick_push_dispatch();
  end if;
  return null;
end;
$$;

drop trigger if exists outbox_kick on public.notification_outbox;
create trigger outbox_kick after insert on public.notification_outbox
  referencing new table as new_rows
  for each statement execute function app.outbox_after_insert();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- retries and anything the insert trigger missed
    perform cron.schedule('mohaya-push-dispatch', '* * * * *',
      'select app.kick_push_dispatch() where exists (select 1 from public.notification_outbox where status = ''pending'' and next_attempt_at <= now())');
    perform cron.schedule('mohaya-prune-outbox', '17 3 * * *', 'select app.prune_outbox()');
  end if;
end $$;

-- Links are in-app paths only; block protocol-relative URLs ("//host") as well.
alter table public.notifications drop constraint if exists notifications_link_in_app;
alter table public.notifications add constraint notifications_link_in_app check (link is null or link !~ '^//');
