-- Mohaya Compound — SYNTHETIC development / staging seed.
-- Every name, phone number and identity number below is fictitious.
-- Identity numbers start with 9 (not a valid Saudi National ID / Iqama prefix).
-- Phone numbers use the +9665000000xx range. Password for every demo account: Mohaya!2026
--
-- The identity HMAC uses the DEV key 'dev-only-identity-hmac-key-not-secret'. The Edge Functions use the same
-- key only when IDENTITY_HMAC_KEY is unset AND APP_ENV=development. Staging/production must set a real secret.

begin;

-- Compound -------------------------------------------------------------------
insert into public.compounds (id, slug, name_ar, name_en, maps_url) values
  ('00000000-0000-4000-8000-000000000001', 'mohaya', 'مجمع المحيا السكني', 'Mohaya Compound',
   'https://maps.google.com/?q=24.7136,46.6753');

insert into public.villas (compound_id, number)
select '00000000-0000-4000-8000-000000000001', g::text from generate_series(1, 120) g;

-- Settings -------------------------------------------------------------------
insert into public.system_settings (compound_id, key, value) values
  ('00000000-0000-4000-8000-000000000001', 'visit.thresholds',
   '{"delivery":{"warning":15,"escalation":25},"visitor":{"warning":240,"escalation":480},"maintenance":{"warning":180,"escalation":360}}'),
  ('00000000-0000-4000-8000-000000000001', 'delivery.optional_fields',
   '{"company":false,"nationality":false,"vehicle":false,"mobile":false}'),
  ('00000000-0000-4000-8000-000000000001', 'identity.capture_enabled', 'false'),
  ('00000000-0000-4000-8000-000000000001', 'retention.days',
   '{"visits":365,"identity_after_last_visit":90,"notifications":90}'),
  ('00000000-0000-4000-8000-000000000001', 'security.require_admin_mfa', 'true'),
  ('00000000-0000-4000-8000-000000000001', 'invitation.max_validity_hours', '24');

-- Maintenance categories -----------------------------------------------------
insert into public.maintenance_categories (code, name_ar, name_en, sort_order) values
  ('plumbing', 'سباك', 'Plumbing', 1),
  ('carpentry', 'نجار', 'Carpentry', 2),
  ('electrical', 'كهربائي', 'Electrical', 3),
  ('tiling', 'بلاط', 'Tiling', 4),
  ('air_conditioning', 'مكيفات', 'Air Conditioning', 5),
  ('gardening', 'مزارع', 'Gardening', 6),
  ('other', 'أخرى', 'Other', 7);

-- Demo auth users (synthetic) ------------------------------------------------
create temporary table seed_users (id uuid, email text, full_name text, mobile text, username text, employee_id text,
  status public.account_status, role public.app_role, villa text, nid text) on commit drop;

insert into seed_users values
  ('10000000-0000-4000-8000-000000000001', 'admin.demo@accounts.mohaya.invalid', 'مدير النظام التجريبي', '+966500000001', 'admin.demo', null, 'active', 'ADMIN', null, null),
  ('10000000-0000-4000-8000-000000000002', 'guard.demo@accounts.mohaya.invalid', 'حارس البوابة التجريبي', '+966500000002', 'guard.demo', 'G-1001', 'active', 'SECURITY_GUARD', null, null),
  ('10000000-0000-4000-8000-000000000003', 'guard.night@accounts.mohaya.invalid', 'حارس الفترة الليلية', '+966500000003', 'guard.night', 'G-1002', 'active', 'SECURITY_GUARD', null, null),
  ('10000000-0000-4000-8000-000000000012', 'villa12@accounts.mohaya.invalid', 'سارة التجريبية', '+966500000012', null, null, 'active', 'RESIDENT', '12', '9000000012'),
  ('10000000-0000-4000-8000-000000000027', 'villa27@accounts.mohaya.invalid', 'خالد التجريبي', '+966500000027', null, null, 'active', 'RESIDENT', '27', '9000000027'),
  ('10000000-0000-4000-8000-000000000045', 'villa45@accounts.mohaya.invalid', 'نورة التجريبية', '+966500000045', null, null, 'pending', 'RESIDENT', '45', '9000000045'),
  ('10000000-0000-4000-8000-000000000060', 'villa60@accounts.mohaya.invalid', 'فهد التجريبي', '+966500000060', null, null, 'suspended', 'RESIDENT', '60', '9000000060');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token)
-- Hosted Supabase Auth cannot read NULL token columns: every token column must be ''.
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email,
  extensions.crypt('Mohaya!2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''
from seed_users;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now()
from seed_users;

insert into public.profiles (id, full_name, mobile, username, employee_id, national_id_hmac, national_id_last4, status)
select id, full_name, mobile, username, employee_id,
  case when nid is null then null else encode(extensions.hmac(nid, 'dev-only-identity-hmac-key-not-secret', 'sha256'), 'hex') end,
  case when nid is null then null else right(nid, 4) end,
  case when status = 'suspended' then 'active' else status end
from seed_users;

-- Active memberships (staff + approved residents incl. the one we suspend below)
insert into public.compound_memberships (compound_id, profile_id, role, villa_id, is_primary)
select '00000000-0000-4000-8000-000000000001', u.id, u.role, v.id, u.role = 'RESIDENT'
from seed_users u
left join public.villas v on v.number = u.villa and v.compound_id = '00000000-0000-4000-8000-000000000001'
where u.status in ('active', 'suspended');

update public.profiles set status = 'suspended', status_reason = 'Synthetic: suspended for testing'
where id = '10000000-0000-4000-8000-000000000060';

-- Registration history
insert into public.resident_registration_requests (compound_id, villa_id, profile_id, full_name, mobile, status, submitted_at, reviewed_by, reviewed_at)
select '00000000-0000-4000-8000-000000000001', v.id, u.id, u.full_name, u.mobile,
  case when u.status = 'pending' then 'pending'::public.registration_status else 'approved' end,
  now() - interval '20 days',
  case when u.status = 'pending' then null else '10000000-0000-4000-8000-000000000001'::uuid end,
  case when u.status = 'pending' then null else now() - interval '19 days' end
from seed_users u join public.villas v on v.number = u.villa and v.compound_id = '00000000-0000-4000-8000-000000000001'
where u.role = 'RESIDENT';

-- Delivery workers / visitors (synthetic) ------------------------------------
insert into public.visitor_profiles (id, compound_id, full_name, id_hmac, id_last4, id_expiry, is_delivery_worker, last_visit_at, created_by) values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'أحمد عامل التوصيل',
   encode(extensions.hmac('9100000001', 'dev-only-identity-hmac-key-not-secret', 'sha256'), 'hex'), '0001', current_date + 400, true, now() - interval '12 minutes', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Rahul Delivery Test',
   encode(extensions.hmac('9200000002', 'dev-only-identity-hmac-key-not-secret', 'sha256'), 'hex'), '0002', current_date + 200, true, now() - interval '3 days', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'محمد مندوب تجريبي',
   encode(extensions.hmac('9300000003', 'dev-only-identity-hmac-key-not-secret', 'sha256'), 'hex'), '0003', current_date + 90, true, now() - interval '1 day', '10000000-0000-4000-8000-000000000002');

-- One delivery currently inside (villa 12) and one finished yesterday (villa 27)
insert into public.access_visits (compound_id, villa_id, kind, visitor_profile_id, visitor_name, status, checked_in_at, checked_in_by)
select '00000000-0000-4000-8000-000000000001', v.id, 'delivery', '20000000-0000-4000-8000-000000000001', 'أحمد عامل التوصيل',
  'inside', now() - interval '12 minutes', '10000000-0000-4000-8000-000000000002'
from public.villas v where v.number = '12' and v.compound_id = '00000000-0000-4000-8000-000000000001';

insert into public.access_visits (compound_id, villa_id, kind, visitor_profile_id, visitor_name, status, checked_in_at, checked_in_by, checked_out_at, checked_out_by)
select '00000000-0000-4000-8000-000000000001', v.id, 'delivery', '20000000-0000-4000-8000-000000000003', 'محمد مندوب تجريبي',
  'exited', now() - interval '1 day 20 minutes', '10000000-0000-4000-8000-000000000002', now() - interval '1 day 9 minutes', '10000000-0000-4000-8000-000000000002'
from public.villas v where v.number = '27' and v.compound_id = '00000000-0000-4000-8000-000000000001';

-- Demo technicians
insert into public.maintenance_technicians (compound_id, full_name, mobile, category_id, is_external)
select '00000000-0000-4000-8000-000000000001', t.name, t.mobile, c.id, t.ext
from (values ('فني السباكة التجريبي', '+966500000101', 'plumbing', false),
             ('فني التكييف التجريبي', '+966500000102', 'air_conditioning', true),
             ('فني الكهرباء التجريبي', '+966500000103', 'electrical', false)) as t(name, mobile, code, ext)
join public.maintenance_categories c on c.code = t.code;

commit;
