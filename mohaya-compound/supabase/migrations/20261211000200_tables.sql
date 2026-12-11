-- Mohaya Compound — core tables.
-- UUID keys, foreign keys, unique/check constraints, server timestamps (UTC).
-- Every business row carries compound_id for compound-level isolation (multi-compound ready).

-- ---------------------------------------------------------------------------
-- Compounds, villas, people
-- ---------------------------------------------------------------------------
create table public.compounds (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name_ar text not null check (length(name_ar) between 2 and 120),
  name_en text not null check (length(name_en) between 2 and 120),
  maps_url text check (maps_url is null or maps_url ~ '^https://'),
  timezone text not null default 'Asia/Riyadh',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.villas (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  number text not null check (number ~ '^[0-9A-Z-]{1,10}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (compound_id, number),
  unique (compound_id, id)
);

-- One row per auth user. Identity numbers are never stored in plain text:
--   national_id_hmac   keyed HMAC-SHA256 (lookup / duplicate detection)
--   national_id_cipher AES-GCM ciphertext (only decrypted server-side for authorised admins)
--   national_id_last4  masked display
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) between 3 and 120),
  mobile text check (mobile is null or mobile ~ '^\+9665[0-9]{8}$'),
  username text check (username is null or username ~ '^[a-z0-9._-]{3,40}$'),
  employee_id text check (employee_id is null or employee_id ~ '^[A-Z0-9-]{2,20}$'),
  national_id_hmac text check (national_id_hmac is null or national_id_hmac ~ '^[0-9a-f]{64}$'),
  national_id_cipher text,
  national_id_last4 text check (national_id_last4 is null or national_id_last4 ~ '^[0-9]{4}$'),
  status public.account_status not null default 'pending',
  status_reason text check (status_reason is null or length(status_reason) <= 300),
  preferred_language text not null default 'ar' check (preferred_language in ('ar', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (username) where username is not null;
create unique index profiles_employee_id_key on public.profiles (employee_id) where employee_id is not null;
create unique index profiles_national_id_key on public.profiles (national_id_hmac) where national_id_hmac is not null;

create table public.compound_memberships (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null,
  villa_id uuid,
  is_primary boolean not null default false,
  status public.membership_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id),
  check ((role = 'RESIDENT') = (villa_id is not null)),
  check (not is_primary or role = 'RESIDENT')
);
create unique index memberships_one_role_per_compound on public.compound_memberships (compound_id, profile_id, role)
  where status = 'active';
-- Prevent duplicate active primary accounts for the same villa.
create unique index memberships_one_primary_per_villa on public.compound_memberships (villa_id)
  where role = 'RESIDENT' and is_primary and status = 'active';
create index memberships_profile_idx on public.compound_memberships (profile_id) where status = 'active';

create table public.resident_registration_requests (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  villa_id uuid not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  full_name text not null,
  mobile text not null check (mobile ~ '^\+9665[0-9]{8}$'),
  status public.registration_status not null default 'pending',
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 500),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id),
  check ((status = 'pending') = (reviewed_at is null))
);
create unique index registration_one_pending_per_profile on public.resident_registration_requests (profile_id) where status = 'pending';
create unique index registration_one_pending_per_villa on public.resident_registration_requests (villa_id) where status = 'pending';
create index registration_compound_status_idx on public.resident_registration_requests (compound_id, status, submitted_at desc);

-- ---------------------------------------------------------------------------
-- Visitors, invitations, visits
-- ---------------------------------------------------------------------------
create table public.visitor_profiles (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  id_hmac text check (id_hmac is null or id_hmac ~ '^[0-9a-f]{64}$'),
  id_cipher text,
  id_last4 text check (id_last4 is null or id_last4 ~ '^[0-9]{4}$'),
  id_expiry date,
  mobile text check (mobile is null or mobile ~ '^\+9665[0-9]{8}$'),
  is_delivery_worker boolean not null default false,
  last_visit_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (compound_id, id)
);
-- No duplicate visitor profiles for the same identity number within a compound.
create unique index visitor_profiles_identity_key on public.visitor_profiles (compound_id, id_hmac) where id_hmac is not null;
create index visitor_profiles_name_idx on public.visitor_profiles (compound_id, lower(full_name));
create index visitor_profiles_mobile_idx on public.visitor_profiles (compound_id, mobile) where mobile is not null;

create table public.visitor_invitations (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  villa_id uuid not null,
  created_by uuid not null references public.profiles(id),
  origin public.invitation_origin not null default 'resident',
  visitor_name text not null check (length(btrim(visitor_name)) between 2 and 120),
  visitor_mobile text check (visitor_mobile is null or visitor_mobile ~ '^\+9665[0-9]{8}$'),
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  -- SHA-256 (hex) of the opaque QR token. The token itself is never stored.
  token_hash text unique check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  status public.invitation_status not null default 'active',
  used_at timestamptz,
  cancelled_at timestamptz,
  decided_by uuid references public.profiles(id),
  client_request_id uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id),
  check (valid_until > valid_from),
  check (valid_until - valid_from <= interval '7 days'),
  check ((status = 'used') = (used_at is not null)),
  check (origin = 'guard_request' or visitor_mobile is not null),
  check (status in ('pending_approval', 'declined', 'cancelled', 'expired') or token_hash is not null)
);
-- No duplicate open invitations for the same visitor/villa/start.
create unique index invitations_no_duplicates on public.visitor_invitations (villa_id, visitor_mobile, valid_from)
  where status in ('pending_approval', 'active') and visitor_mobile is not null;
create index invitations_villa_idx on public.visitor_invitations (villa_id, valid_from desc);
create index invitations_compound_window_idx on public.visitor_invitations (compound_id, status, valid_from);

create table public.access_visits (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  villa_id uuid not null,
  kind public.visit_kind not null,
  visitor_profile_id uuid,
  invitation_id uuid unique references public.visitor_invitations(id),
  maintenance_request_id uuid,
  visitor_name text not null check (length(btrim(visitor_name)) between 2 and 120),
  status public.visit_status not null default 'inside',
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid not null references public.profiles(id),
  checked_out_at timestamptz,
  checked_out_by uuid references public.profiles(id),
  duration_minutes integer generated always as (
    case when checked_out_at is null then null
         else floor(extract(epoch from (checked_out_at - checked_in_at)) / 60)::integer end
  ) stored,
  missing_confirmation boolean not null default false,
  overdue_at timestamptz,
  client_request_id uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id),
  foreign key (compound_id, visitor_profile_id) references public.visitor_profiles(compound_id, id),
  check ((status = 'exited') = (checked_out_at is not null)),
  check (checked_out_at is null or checked_out_at >= checked_in_at),
  check ((checked_out_at is null) = (checked_out_by is null)),
  check (kind <> 'delivery' or visitor_profile_id is not null)
);
-- A person can only be inside once at a time (prevents duplicate active visits).
create unique index visits_one_open_per_visitor on public.access_visits (visitor_profile_id)
  where status = 'inside' and visitor_profile_id is not null;
create index visits_inside_idx on public.access_visits (compound_id, checked_in_at) where status = 'inside';
create index visits_villa_idx on public.access_visits (villa_id, checked_in_at desc);
create index visits_compound_day_idx on public.access_visits (compound_id, checked_in_at desc);
create index visits_name_idx on public.access_visits (compound_id, lower(visitor_name)) where status = 'inside';

create table public.delivery_confirmations (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  visit_id uuid not null unique references public.access_visits(id) on delete cascade,
  villa_id uuid not null,
  response public.delivery_response not null,
  responded_by uuid not null references public.profiles(id),
  responded_at timestamptz not null default now(),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id)
);

-- ---------------------------------------------------------------------------
-- Maintenance
-- ---------------------------------------------------------------------------
create table public.maintenance_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]{2,30}$'),
  name_ar text not null,
  name_en text not null,
  sort_order smallint not null default 0,
  is_active boolean not null default true
);

create sequence public.maintenance_reference_seq;

create table public.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  villa_id uuid not null,
  reference text not null unique,
  category_id uuid not null references public.maintenance_categories(id),
  description text not null check (length(btrim(description)) between 5 and 1000),
  priority public.maintenance_priority not null default 'normal',
  preferred_at timestamptz,
  status public.maintenance_status not null default 'submitted',
  requested_by uuid not null references public.profiles(id),
  contact_name text not null,
  contact_mobile text check (contact_mobile is null or contact_mobile ~ '^\+9665[0-9]{8}$'),
  rating smallint check (rating between 1 and 5),
  rating_comment text check (rating_comment is null or length(rating_comment) <= 500),
  completed_at timestamptz,
  closed_at timestamptz,
  client_request_id uuid unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id),
  check (rating is null or status in ('resident_confirmed', 'closed'))
);
create index maintenance_villa_idx on public.maintenance_requests (villa_id, created_at desc);
create index maintenance_compound_status_idx on public.maintenance_requests (compound_id, status, created_at desc);

alter table public.access_visits
  add constraint access_visits_maintenance_fk foreign key (maintenance_request_id) references public.maintenance_requests(id);

create table public.maintenance_technicians (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  mobile text check (mobile is null or mobile ~ '^\+9665[0-9]{8}$'),
  category_id uuid references public.maintenance_categories(id),
  is_external boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.maintenance_assignments (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  request_id uuid not null references public.maintenance_requests(id) on delete cascade,
  technician_id uuid not null references public.maintenance_technicians(id),
  scheduled_at timestamptz,
  is_current boolean not null default true,
  assigned_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index assignments_one_current on public.maintenance_assignments (request_id) where is_current;

create table public.maintenance_history (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  request_id uuid not null references public.maintenance_requests(id) on delete cascade,
  from_status public.maintenance_status,
  to_status public.maintenance_status not null,
  note text check (note is null or length(note) <= 1000),
  is_internal boolean not null default false,
  actor_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create index maintenance_history_request_idx on public.maintenance_history (request_id, created_at);

create table public.maintenance_attachments (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  request_id uuid not null references public.maintenance_requests(id) on delete cascade,
  storage_path text not null unique check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  uploaded_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications, alerts, audit, settings
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  event public.notification_event not null,
  -- Non-sensitive render parameters only (e.g. villa number, first name, reference). Never identity numbers.
  params jsonb not null default '{}'::jsonb check (jsonb_typeof(params) = 'object'),
  link text check (link is null or link ~ '^/[A-Za-z0-9/_?=&-]*$'),
  dedupe_key text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (recipient_id, dedupe_key)
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth_secret text not null,
  user_agent text check (user_agent is null or length(user_agent) <= 300),
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);
create index push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null unique references public.notifications(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  status public.outbox_status not null default 'pending',
  attempts smallint not null default 0 check (attempts between 0 and 20),
  next_attempt_at timestamptz not null default now(),
  last_error text check (last_error is null or length(last_error) <= 500),
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index outbox_pending_idx on public.notification_outbox (next_attempt_at) where status = 'pending';

create table public.security_alerts (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  kind public.alert_kind not null,
  visit_id uuid references public.access_visits(id) on delete set null,
  villa_id uuid,
  status public.alert_status not null default 'open',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id),
  foreign key (compound_id, villa_id) references public.villas(compound_id, id)
);
create unique index alerts_one_per_visit_kind on public.security_alerts (visit_id, kind) where visit_id is not null;
create index alerts_open_idx on public.security_alerts (compound_id, created_at desc) where status <> 'resolved';

-- Append-only, hash-chained audit log (see app.tg_audit_chain).
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  compound_id uuid references public.compounds(id) on delete restrict,
  actor_id uuid,
  action text not null check (action ~ '^[a-z_.]{3,60}$'),
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  prev_hash text,
  row_hash text not null
);
create index audit_compound_idx on public.audit_logs (compound_id, created_at desc);
create index audit_entity_idx on public.audit_logs (entity_type, entity_id);

create table public.system_settings (
  id uuid primary key default gen_random_uuid(),
  compound_id uuid not null references public.compounds(id) on delete restrict,
  key text not null check (key ~ '^[a-z_.]{3,60}$'),
  value jsonb not null,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  unique (compound_id, key)
);

-- Login/registration throttling (service role only).
create table app.rate_limits (
  bucket text primary key,
  window_started_at timestamptz not null default now(),
  hits integer not null default 0
);

-- ---------------------------------------------------------------------------
-- Triggers: updated_at + controlled status transitions
-- ---------------------------------------------------------------------------
create trigger compounds_touch before update on public.compounds for each row execute function app.tg_touch_updated_at();
create trigger profiles_touch before update on public.profiles for each row execute function app.tg_touch_updated_at();
create trigger memberships_touch before update on public.compound_memberships for each row execute function app.tg_touch_updated_at();
create trigger visitor_profiles_touch before update on public.visitor_profiles for each row execute function app.tg_touch_updated_at();
create trigger invitations_touch before update on public.visitor_invitations for each row execute function app.tg_touch_updated_at();
create trigger visits_touch before update on public.access_visits for each row execute function app.tg_touch_updated_at();
create trigger maintenance_touch before update on public.maintenance_requests for each row execute function app.tg_touch_updated_at();
create trigger technicians_touch before update on public.maintenance_technicians for each row execute function app.tg_touch_updated_at();

create trigger profiles_status before update of status on public.profiles
  for each row execute function app.tg_status_transition('account');
create trigger registration_status before update of status on public.resident_registration_requests
  for each row execute function app.tg_status_transition('registration');
create trigger visits_status before update of status on public.access_visits
  for each row execute function app.tg_status_transition('visit');
create trigger invitations_status before update of status on public.visitor_invitations
  for each row execute function app.tg_status_transition('invitation');
create trigger maintenance_status before update of status on public.maintenance_requests
  for each row execute function app.tg_status_transition('maintenance');

-- A closed visit can never be reopened or have its exit time changed (prevents duplicate check-out records).
create or replace function app.tg_visit_immutable_after_exit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'exited' and (new.checked_out_at is distinct from old.checked_out_at
                                or new.checked_in_at is distinct from old.checked_in_at
                                or new.status is distinct from old.status) then
    raise exception 'visit already checked out' using errcode = 'P0001', hint = 'ALREADY_CHECKED_OUT';
  end if;
  return new;
end;
$$;
create trigger visits_immutable_after_exit before update on public.access_visits
  for each row execute function app.tg_visit_immutable_after_exit();
