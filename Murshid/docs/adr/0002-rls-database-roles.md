# 0002. Row-level security with three database roles; RLS enabled, not forced

**Status:** accepted, Phase 1.

## Context

Tenant isolation must hold even if application code forgets a filter. The plan said every
tenant table would `ENABLE` and `FORCE` row-level security.

## Decision

- Three login roles, created by `pnpm db:bootstrap`:
  - `murshid_owner` owns the schema. Only migrations, the seed and the framework CLI use it.
  - `murshid_app` runs web and worker, with `NOBYPASSRLS`.
  - `murshid_platform` writes global content (framework packs, system roles, skills) and
    manages tenants.
- `withTenant()` sets transaction-local settings (`app.tenant_id`, `app.user_id`,
  `app.actor_type`, request ID, client IP, user agent, audit reason). Policies read them
  through `app.current_tenant_id()`, so a query without a tenant context returns nothing.
- Tables that hold both global and tenant rows allow reads of `tenant_id IS NULL` and writes
  only to the caller's tenant; the platform role may write only global rows.
- Work that must cross tenants (listing a user's memberships, the outbox relay, nightly jobs,
  break-glass) goes through narrow `SECURITY DEFINER` functions.
- RLS is **enabled but not forced**. The runtime roles are not table owners, so the policies
  bind them in full. `FORCE` would only bind the owner, which the running system never uses,
  and it would get in the way of migrations and repair work.

## Consequences

- An integration test lists every table with a `tenant_id` and fails if RLS, a policy or the
  audit trigger is missing. Another runs raw SQL as `murshid_app` without a context and
  expects zero rows.
- Anyone holding the owner credentials bypasses RLS. Treat them like the DBA's credentials:
  keep them out of the app's runtime environment.
