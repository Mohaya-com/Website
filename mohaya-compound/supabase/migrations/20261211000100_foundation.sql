-- Mohaya Compound — foundation: extensions, private schema, enums, status transition rules.
-- All timestamps are timestamptz (stored UTC). Display timezone is Asia/Riyadh (client side).

create extension if not exists pgcrypto with schema extensions;

-- Private schema for helpers that must not be exposed through the REST API.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('RESIDENT', 'SECURITY_GUARD', 'ADMIN');
create type public.account_status as enum ('pending', 'active', 'rejected', 'suspended');
create type public.registration_status as enum ('pending', 'approved', 'rejected');
create type public.membership_status as enum ('active', 'revoked');
create type public.visit_kind as enum ('delivery', 'visitor', 'maintenance');
create type public.visit_status as enum ('inside', 'exited');
create type public.invitation_status as enum ('pending_approval', 'active', 'used', 'cancelled', 'expired', 'declined');
create type public.invitation_origin as enum ('resident', 'guard_request');
create type public.delivery_response as enum ('received', 'not_mine');
create type public.maintenance_status as enum (
  'submitted', 'accepted', 'assigned', 'scheduled', 'in_progress', 'completed',
  'resident_confirmed', 'closed', 'cancelled', 'reopened', 'on_hold'
);
create type public.maintenance_priority as enum ('normal', 'urgent');
create type public.alert_kind as enum ('visit_overdue', 'delivery_rejected', 'missing_confirmation', 'invalid_pass', 'other');
create type public.alert_status as enum ('open', 'acknowledged', 'resolved');
create type public.notification_event as enum (
  'delivery_entered', 'delivery_received', 'delivery_rejected', 'delivery_exited',
  'invitation_created', 'invitation_approval_requested', 'visitor_arrived', 'visitor_exited',
  'visit_overdue',
  'maintenance_created', 'maintenance_accepted', 'maintenance_scheduled', 'maintenance_completed',
  'maintenance_updated',
  'registration_submitted', 'registration_approved', 'registration_rejected'
);
create type public.outbox_status as enum ('pending', 'sent', 'failed', 'skipped');

-- ---------------------------------------------------------------------------
-- Controlled status transitions (enforced by triggers on every status column)
-- ---------------------------------------------------------------------------
create table app.status_transitions (
  machine text not null,
  from_status text not null,
  to_status text not null,
  primary key (machine, from_status, to_status)
);

insert into app.status_transitions (machine, from_status, to_status) values
  -- accounts
  ('account', 'pending', 'active'), ('account', 'pending', 'rejected'),
  ('account', 'active', 'suspended'), ('account', 'suspended', 'active'),
  ('account', 'rejected', 'pending'),
  -- registration requests
  ('registration', 'pending', 'approved'), ('registration', 'pending', 'rejected'),
  -- visits
  ('visit', 'inside', 'exited'),
  -- invitations
  ('invitation', 'pending_approval', 'active'), ('invitation', 'pending_approval', 'declined'),
  ('invitation', 'pending_approval', 'cancelled'), ('invitation', 'pending_approval', 'expired'),
  ('invitation', 'active', 'used'), ('invitation', 'active', 'cancelled'), ('invitation', 'active', 'expired'),
  -- maintenance
  ('maintenance', 'submitted', 'accepted'), ('maintenance', 'submitted', 'cancelled'), ('maintenance', 'submitted', 'on_hold'),
  ('maintenance', 'accepted', 'assigned'), ('maintenance', 'accepted', 'cancelled'), ('maintenance', 'accepted', 'on_hold'),
  ('maintenance', 'assigned', 'scheduled'), ('maintenance', 'assigned', 'in_progress'), ('maintenance', 'assigned', 'cancelled'), ('maintenance', 'assigned', 'on_hold'),
  ('maintenance', 'scheduled', 'in_progress'), ('maintenance', 'scheduled', 'assigned'), ('maintenance', 'scheduled', 'cancelled'), ('maintenance', 'scheduled', 'on_hold'),
  ('maintenance', 'in_progress', 'completed'), ('maintenance', 'in_progress', 'on_hold'),
  ('maintenance', 'completed', 'resident_confirmed'), ('maintenance', 'completed', 'reopened'), ('maintenance', 'completed', 'closed'),
  ('maintenance', 'resident_confirmed', 'closed'),
  ('maintenance', 'on_hold', 'accepted'), ('maintenance', 'on_hold', 'assigned'), ('maintenance', 'on_hold', 'scheduled'),
  ('maintenance', 'on_hold', 'in_progress'), ('maintenance', 'on_hold', 'cancelled'),
  ('maintenance', 'reopened', 'accepted'), ('maintenance', 'reopened', 'assigned'), ('maintenance', 'reopened', 'scheduled'),
  ('maintenance', 'reopened', 'in_progress'), ('maintenance', 'reopened', 'cancelled'), ('maintenance', 'reopened', 'on_hold');

create or replace function app.assert_transition(p_machine text, p_from text, p_to text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_from is not distinct from p_to then
    return;
  end if;
  if not exists (
    select 1 from app.status_transitions t
    where t.machine = p_machine and t.from_status = p_from and t.to_status = p_to
  ) then
    raise exception 'invalid % status transition: % -> %', p_machine, p_from, p_to
      using errcode = 'P0001', hint = 'INVALID_TRANSITION';
  end if;
end;
$$;

-- Generic trigger: TG_ARGV[0] = machine name. Works on any table with a "status" column.
create or replace function app.tg_status_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform app.assert_transition(tg_argv[0], old.status::text, new.status::text);
  return new;
end;
$$;

create or replace function app.tg_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
