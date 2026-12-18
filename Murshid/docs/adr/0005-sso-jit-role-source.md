# 0005. SSO just-in-time provisioning and role assignments that record their source

**Status:** accepted, Phase 1.

## Context

With Entra ID or AD FS, the bank's identity provider decides who belongs to which group.
Murshid must create users on first sign-in and keep their roles in step with the IdP's groups,
without deleting roles that a Tenant Admin granted by hand.

## Decision

- Each tenant's SSO configuration (`tenant_sso_config`) holds its email domains, a group-to-role
  map and a default role. `app.sso_provider_tenant()` (a `SECURITY DEFINER` function) finds the
  tenant for a provider before any tenant context exists.
- On every SSO sign-in, `provisionSsoUser()` checks the email domain, creates the membership if
  needed, and syncs roles from the group claim (`mapping.extraFields.groups`). A sign-in from a
  provider that no enabled tenant owns is refused.
- `role_assignment.source` is `manual` or `sso`. The sync adds and removes only `sso`
  assignments, so a manual grant survives a change in the IdP.

## Consequences

- Removing someone from an IdP group takes effect at their next sign-in, not immediately. SCIM
  (Phase 6) closes that gap.
- Group IDs (Entra object IDs) are opaque. The admin page shows the map so that admins can
  check it against the IdP.
