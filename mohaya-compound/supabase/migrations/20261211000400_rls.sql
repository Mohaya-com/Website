-- Mohaya Compound — Row Level Security and grants.
-- Default deny: RLS on every table, table privileges revoked, then only SELECT is granted
-- (column-limited where tables hold sensitive fields). All writes go through RPC functions.

do $$
declare t text;
begin
  foreach t in array array[
    'compounds','villas','profiles','compound_memberships','resident_registration_requests',
    'visitor_profiles','visitor_invitations','access_visits','delivery_confirmations',
    'maintenance_categories','maintenance_requests','maintenance_technicians','maintenance_assignments',
    'maintenance_history','maintenance_attachments','notifications','push_subscriptions',
    'notification_outbox','security_alerts','audit_logs','system_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

alter table app.rate_limits enable row level security;
revoke all on app.rate_limits from public, anon, authenticated;
revoke all on app.status_transitions from public, anon, authenticated;
revoke usage, select on sequence public.maintenance_reference_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- compounds / villas / settings / categories
-- ---------------------------------------------------------------------------
grant select on public.compounds to authenticated;
create policy compounds_member_read on public.compounds for select to authenticated
  using (app.is_member(id));

grant select on public.villas to authenticated;
create policy villas_staff_read on public.villas for select to authenticated
  using (app.is_staff(compound_id));
create policy villas_resident_read on public.villas for select to authenticated
  using (app.is_resident_of(id));

grant select on public.system_settings to authenticated;
create policy settings_member_read on public.system_settings for select to authenticated
  using (app.is_member(compound_id));

grant select on public.maintenance_categories to authenticated;
create policy categories_read on public.maintenance_categories for select to authenticated
  using (auth.uid() is not null);

-- ---------------------------------------------------------------------------
-- profiles (identity columns excluded from the grant)
-- ---------------------------------------------------------------------------
grant select (id, full_name, mobile, username, employee_id, national_id_last4, status, status_reason,
              preferred_language, created_at, updated_at)
  on public.profiles to authenticated;

create policy profiles_self_read on public.profiles for select to authenticated
  using (id = auth.uid());
create policy profiles_admin_read on public.profiles for select to authenticated
  using (
    exists (select 1 from public.compound_memberships m where m.profile_id = profiles.id and app.is_admin(m.compound_id))
    or exists (select 1 from public.resident_registration_requests r where r.profile_id = profiles.id and app.is_admin(r.compound_id))
  );

-- ---------------------------------------------------------------------------
-- memberships / registration requests
-- ---------------------------------------------------------------------------
grant select on public.compound_memberships to authenticated;
create policy memberships_self_read on public.compound_memberships for select to authenticated
  using (profile_id = auth.uid());
create policy memberships_admin_read on public.compound_memberships for select to authenticated
  using (app.is_admin(compound_id));

grant select on public.resident_registration_requests to authenticated;
create policy registrations_self_read on public.resident_registration_requests for select to authenticated
  using (profile_id = auth.uid());
create policy registrations_admin_read on public.resident_registration_requests for select to authenticated
  using (app.is_admin(compound_id));

-- ---------------------------------------------------------------------------
-- visitors / invitations / visits / confirmations
-- ---------------------------------------------------------------------------
grant select (id, compound_id, full_name, id_last4, id_expiry, mobile, is_delivery_worker, last_visit_at, created_at)
  on public.visitor_profiles to authenticated;
create policy visitor_profiles_staff_read on public.visitor_profiles for select to authenticated
  using (app.is_staff(compound_id));

grant select (id, compound_id, villa_id, created_by, origin, visitor_name, visitor_mobile, valid_from, valid_until,
              status, used_at, cancelled_at, decided_by, created_at, updated_at)
  on public.visitor_invitations to authenticated;
create policy invitations_resident_read on public.visitor_invitations for select to authenticated
  using (app.is_resident_of(villa_id));
create policy invitations_staff_read on public.visitor_invitations for select to authenticated
  using (app.is_staff(compound_id));

grant select on public.access_visits to authenticated;
create policy visits_resident_read on public.access_visits for select to authenticated
  using (app.is_resident_of(villa_id));
create policy visits_staff_read on public.access_visits for select to authenticated
  using (app.is_staff(compound_id));

grant select on public.delivery_confirmations to authenticated;
create policy confirmations_resident_read on public.delivery_confirmations for select to authenticated
  using (app.is_resident_of(villa_id));
create policy confirmations_staff_read on public.delivery_confirmations for select to authenticated
  using (app.is_staff(compound_id));

-- ---------------------------------------------------------------------------
-- maintenance (guards have no access)
-- ---------------------------------------------------------------------------
grant select on public.maintenance_requests to authenticated;
create policy maintenance_resident_read on public.maintenance_requests for select to authenticated
  using (app.is_resident_of(villa_id));
create policy maintenance_admin_read on public.maintenance_requests for select to authenticated
  using (app.is_admin(compound_id));

grant select (id, compound_id, full_name, category_id, is_external, is_active) on public.maintenance_technicians to authenticated;
create policy technicians_admin_read on public.maintenance_technicians for select to authenticated
  using (app.is_admin(compound_id));
create policy technicians_resident_read on public.maintenance_technicians for select to authenticated
  using (exists (
    select 1 from public.maintenance_assignments a
    join public.maintenance_requests r on r.id = a.request_id
    where a.technician_id = maintenance_technicians.id and a.is_current and app.is_resident_of(r.villa_id)
  ));
-- admins also need technician mobile numbers
grant select (mobile) on public.maintenance_technicians to authenticated;
-- (row access to mobile is still limited by the policies above; residents see only assigned technicians)

grant select on public.maintenance_assignments to authenticated;
create policy assignments_resident_read on public.maintenance_assignments for select to authenticated
  using (exists (select 1 from public.maintenance_requests r where r.id = request_id and app.is_resident_of(r.villa_id)));
create policy assignments_admin_read on public.maintenance_assignments for select to authenticated
  using (app.is_admin(compound_id));

grant select on public.maintenance_history to authenticated;
create policy history_resident_read on public.maintenance_history for select to authenticated
  using (not is_internal and exists (
    select 1 from public.maintenance_requests r where r.id = request_id and app.is_resident_of(r.villa_id)));
create policy history_admin_read on public.maintenance_history for select to authenticated
  using (app.is_admin(compound_id));

grant select on public.maintenance_attachments to authenticated;
create policy attachments_resident_read on public.maintenance_attachments for select to authenticated
  using (exists (select 1 from public.maintenance_requests r where r.id = request_id and app.is_resident_of(r.villa_id)));
create policy attachments_admin_read on public.maintenance_attachments for select to authenticated
  using (app.is_admin(compound_id));

-- ---------------------------------------------------------------------------
-- notifications / push subscriptions / alerts / audit
-- ---------------------------------------------------------------------------
grant select on public.notifications to authenticated;
create policy notifications_own_read on public.notifications for select to authenticated
  using (recipient_id = auth.uid());

grant select (id, profile_id, endpoint, user_agent, created_at, last_success_at) on public.push_subscriptions to authenticated;
grant delete on public.push_subscriptions to authenticated;
create policy push_own_read on public.push_subscriptions for select to authenticated
  using (profile_id = auth.uid());
create policy push_own_delete on public.push_subscriptions for delete to authenticated
  using (profile_id = auth.uid());

-- notification_outbox: service role only (no grants to authenticated).

grant select on public.security_alerts to authenticated;
create policy alerts_staff_read on public.security_alerts for select to authenticated
  using (app.is_staff(compound_id));

grant select on public.audit_logs to authenticated;
create policy audit_admin_read on public.audit_logs for select to authenticated
  using (compound_id is not null and app.is_admin(compound_id));

-- Nobody but the definer functions may write audit rows.
revoke insert, update, delete, truncate on public.audit_logs from service_role;
grant insert on public.audit_logs to service_role;
