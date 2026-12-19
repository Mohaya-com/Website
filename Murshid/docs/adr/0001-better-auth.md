# 0001. Better Auth for credentials, TOTP, sessions and per-tenant SSO

**Status:** accepted, Phase 1. Approved as decision D2.

## Context

The brief named Auth.js. Banks need OIDC (Entra ID) and SAML 2.0 (AD FS), registered per
tenant at runtime, plus TOTP and revocable sessions. Auth.js has no SAML support, its v5 is
still in beta, and its maintainers now point new projects to Better Auth.

## Decision

Use Better Auth 1.7 with the Prisma adapter, tables in the `auth` schema, and the `twoFactor`
and `sso` plugins. Murshid wraps it in `packages/core/src/auth`:

- Public sign-up, SSO provider registration and account deletion are switched off at the HTTP
  router (`DISABLED_PATHS`). Users are created by admins, the seed or SSO. Providers are
  registered only through `registerTenantSso()`, which checks `sso:manage`, validates the
  group-to-role map and records the tenant mapping.
- Sessions live in the database. Better Auth's `expiresIn` is the idle timeout; Murshid's
  `getAuthSession()` adds the absolute lifetime and the stricter per-tenant idle timeout, and
  reads the session before Better Auth refreshes it so that idle sessions really expire.
- Lockout and rate limits are kept in Redis (`limits.ts`), so they hold across web replicas.
- Sign-in, failed sign-in, lockout, sign-out and expiry are written to the audit log of every
  tenant the user belongs to, because sign-in happens before a tenant is chosen.

## Consequences

- `disabledPaths` affects only the HTTP router: server code calling `auth.api.*` directly
  bypasses it, so those calls must stay inside services that check permissions.
- SAML is configured through the same plugin. OIDC is tested end to end against a mock
  provider, SAML against an in-process test IdP ([0007](0007-saml-service-provider.md)).
- Linking an SSO identity to an existing password account is disabled until a tenant needs
  it, to avoid account takeover through a misconfigured IdP.
