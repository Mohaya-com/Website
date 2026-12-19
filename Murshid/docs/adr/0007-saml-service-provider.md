# 0007. SAML service-provider settings

**Status:** accepted, Phase 1.

## Context

Banks that run AD FS, or Entra ID with SAML, need SAML 2.0 sign-in. Testing it end to end
showed that the first version of `registerTenantSso()` could not register a SAML provider at
all. Better Auth's SSO plugin treats a SAML provider's `issuer` as the service provider's
(Murshid's) entity ID and requires the IdP's entity ID in `idpMetadata.entityID`. The
plugin's replay protection also stores single-use records under ids that are not UUIDs.

## Decision

- A tenant admin enters the IdP's entity ID as `issuer`, its sign-in URL and its signing
  certificate. Murshid derives everything on its own side:
  - SP entity ID and default audience: the metadata URL,
    `/api/auth/sso/saml2/sp/metadata?providerId=<id>`. The admin gives this URL to the IdP.
  - Assertion consumer service: `/api/auth/sso/saml2/sp/acs/<id>` (HTTP-POST).
  - Redirect after sign-in, when the request names none: `/dashboard`.
- **Signed assertions are required** (`wantAssertionsSigned`). This is the default for Entra ID
  and AD FS. A response with only the outer message signed is refused.
- `auth.verification.id` is `text`, not `uuid` (migration `20261218000005`). Better Auth
  derives these ids from the value it guards (a SAML assertion ID, for example), so that a
  second insert of the same value fails.

## Consequences

- The integration test (`auth.int.test.ts`) runs SP-initiated sign-in against an in-process
  samlify IdP that signs with a throwaway certificate. Checked:
  - first sign-in creates the member, maps the groups attribute (Entra's claim URI) to roles,
    and audits it;
  - a replayed response is refused;
  - an altered assertion is refused, and so is one signed with a different key;
  - a RelayState can't be used twice, even after a failed attempt.
- Not yet tested against a real AD FS or Entra ID tenant. The fallback in ARCHITECTURE.md §2
  (Keycloak in front as a single OIDC provider) still applies.
- Signed AuthnRequests, encrypted assertions and single logout are not configured. They come
  with the first bank pilot if its IdP requires them.
- The SSO admin page registers OIDC only; SAML is registered through the same service and gets
  its form with the AD FS pilot.
