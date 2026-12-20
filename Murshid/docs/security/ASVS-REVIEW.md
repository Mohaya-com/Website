# Application security review (OWASP ASVS)

A self-review of Murshid against the chapters of the OWASP Application Security Verification
Standard 4.0.3, aiming at Level 2, the level for applications that handle sensitive data. It
was written by the team that built Murshid, from the code and its tests. It is **not** an
independent assessment, and it doesn't replace the penetration test the bank should
commission before go-live. ASVS 5.0 reorganises the requirements; mapping this review onto
it is listed under follow-ups.

Status: **Met**: the chapter's L2 intent is implemented, with the evidence listed. **Partly**:
implemented with the gaps named. **Deployment**: it depends on how the bank runs Murshid
(INSTALL.md, from 6.6).

| Chapter | Status | How Murshid meets it | Evidence |
| --- | --- | --- | --- |
| V1 Architecture | Met | Documented trust boundaries (web, worker, database roles, outbox); one data-access path per tenant; module boundaries enforced; ADRs for security decisions | `docs/ARCHITECTURE.md`, `docs/adr/`, `.dependency-cruiser.cjs` |
| V2 Authentication | Partly | Passwords 12–128 characters, hashed by Better Auth; TOTP MFA, required for privileged roles; lockout after repeated failures; sign-in rate limit per IP; OIDC and SAML SSO; break-glass for platform admins only, with a reason. **Gap:** no breached-password check | `core/auth`, `auth.int.test.ts` (password, MFA, lockout, OIDC and SAML), e2e phase 1 |
| V3 Session management | Met | httpOnly, SameSite=Lax cookies, Secure in production; idle and absolute timeouts; no cookie cache, so revocation is immediate; sign-out ends the session on the server; a suspended or removed membership loses access at the next request | `core/auth/instance.ts`, `auth.int.test.ts` (idle and absolute timeouts), `session-policy.test.ts`, `scim.int.test.ts` |
| V4 Access control | Met | Deny by default: every service starts with `requirePermission`; scoped roles; segregation of duties; PostgreSQL row-level security on every tenant table, under a non-owner, NOBYPASSRLS role; cross-tenant needs go through small SECURITY DEFINER functions | `shared/rbac.ts`, `rbac.test.ts`, `sod.test.ts`, `rls.int.test.ts` |
| V5 Validation, sanitisation, encoding | Met | Zod schemas on every service input; SQL only through tagged templates (lint-enforced); React output encoding, no `dangerouslySetInnerHTML`; nonce-based CSP; file names cleaned | `eslint.config.js`, `proxy.ts` |
| V6 Stored cryptography | Met | Integration secrets: AES-256-GCM envelope encryption, a key ring with rotation (`pnpm secrets:rotate`); SCIM tokens and session tokens stored as hashes; SHA-256 audit hash chain; secrets only in the environment | `core/secrets`, `secrets.test.ts`, `rotate.int.test.ts`, KEY-ROTATION.md |
| V7 Error handling and logging | Met | Typed service errors map to codes and messages, never stack traces; structured JSON logs with redaction; an append-only audit log with a per-tenant hash chain, verified nightly, by the restore and on the audit page; request ids end to end | `core/errors`, `core/logger`, `db/src/audit.int.test.ts`, `scripts/restore.sh` |
| V8 Data protection | Met | Tenant isolation in the database; `cache-control: no-store` on API answers; personal data redacted before any model call; peer benchmark aggregates only, with at least five other banks; backups mode 600, encrypted at rest by the target | `ai/redaction.ts`, `benchmarking.int.test.ts`, BACKUP-RESTORE.md |
| V9 Communication | Deployment | HSTS in production; outbound integrations HTTPS only, with addresses checked at connect time against private and metadata ranges (SSRF); TLS termination and ciphers are set at the bank's ingress | `integrations/src/http.ts`, `http.test.ts` |
| V10 Malicious code | Met | Frozen lockfile; CycloneDX SBOM; `pnpm audit` reviewed and fixed; no `eval` (the production CSP has no `unsafe-eval`); only the build scripts that need it may run on install | `scripts/sbom.mjs`, DEPENDENCIES.md, `pnpm-workspace.yaml` |
| V11 Business logic | Met | State machines for tasks, approvals and ITSM records; approvals before AI-proposed tasks are created; per-person request budgets for the API and server actions (429 with `retry-after`); SCIM budgets per token | `shared/tasks.ts`, `shared/itsm.ts`, `request-limit.int.test.ts` |
| V12 Files and resources | Partly | An allowlist of evidence types by extension; a 20 MB limit; files written once under their SHA-256; downloads as attachments with `nosniff` and a sandbox CSP; no user-controlled paths. **Gaps:** no malware scan, and the content isn't checked against the extension | `core/evidence`, `lib/download.ts` |
| V13 API and web services | Met | Session-authenticated JSON API with tenant resolution and rate limits; SCIM 2.0 with bearer tokens shown once and stored hashed; Better Auth's trusted-origin check; Next.js server actions check the origin | `lib/api.ts`, `lib/scim.ts`, `scim.int.test.ts` |
| V14 Configuration | Met | Settings validated at start-up; production rejects development secrets and keys; security headers (CSP, frame-ancestors none, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy); no `x-powered-by` | `core/config`, `next.config.ts`, `proxy.ts` |

## Content-Security-Policy

`proxy.ts` sets the policy per request, with a fresh nonce:

```
default-src 'self'; script-src 'self' 'nonce-…' 'strict-dynamic'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

Only scripts that carry the nonce run, plus scripts they load (`strict-dynamic`), so injected
markup can't run code. Styles allow inline attributes, because the charts and the calendar
position elements with `style=""`. Inline styles can't run code, but they are the policy's
remaining weakness. File downloads carry their own stricter policy (`default-src 'none';
sandbox`).

## Follow-ups

1. **Malware scanning of uploads.** Add a ClamAV sidecar (open source, free) that the evidence
   and knowledge services call before storing a file, and a quarantine state. Until then, the
   bank's gateway or endpoint protection should scan downloads.
2. **Check content against its extension** (magic bytes) for evidence uploads.
3. **Breached-password check** for local accounts. Use an offline list, because an online
   lookup would send data to a third party. SSO accounts are covered by the bank's identity
   provider.
4. **Drop `style-src 'unsafe-inline'`.** Move chart and calendar positioning to CSS variables set
   from nonce'd styles.
5. **Map this review onto ASVS 5.0.**
6. **Independent penetration test** of a staging deployment before production, by a firm the
   bank approves.
