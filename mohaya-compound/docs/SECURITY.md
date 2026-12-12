# Security & Privacy

Status: implemented and reviewed in Phase 9 (see `PROGRESS.md`). Not production-ready until real-device
testing, an independent security review, privacy (PDPL) approval and deployment validation are done.

## Implemented in Phase 2
- RLS on all 21 tables; privileges revoked; column-limited grants hide `national_id_hmac/cipher`,
  `id_hmac/cipher`, `token_hash`, push keys from every client role.
- Writes only via `SECURITY DEFINER` RPCs with `search_path = ''`.
- Admin MFA (AAL2) enforced in `app.is_admin()`; the MFA requirement cannot be changed through the API.
- Login: no account enumeration, timing equalisation, per-IP and per-account rate limits, account state
  only after a correct password, session revoked for non-active accounts.
- Registration: never confirms whether an identity number is already registered.
- Identity numbers: HMAC-SHA256 (server key) + AES-256-GCM; last 4 digits for display.
- Audit log: append-only + hash chain + verification function.

## Data classification
| Class | Examples | Handling |
|---|---|---|
| Secret | service-role key, HMAC key, AES key, VAPID private key | Edge Function secrets only. Never in `VITE_*`, git, logs. |
| Restricted | National ID / Iqama numbers, ID expiry | HMAC for lookup + AES-GCM ciphertext; UI shows last 4 only; never in QR, URLs, push, logs. Capture disabled until PDPL approval. |
| Personal | names, mobile numbers, visit history | RLS by compound + villa; not cached by the service worker. |
| Internal | settings, aggregates | admin only. |

## Controls
- **RLS** on every application table; default deny. Helper functions `app.current_role()`,
  `app.current_compound()`, `app.current_villa()` read from `compound_memberships` (not from client claims).
- **RBAC** enforced in RPCs and RLS: residents see only their villa; guards see active visits and
  today's expected visitors for their compound, no maintenance; admins see their compound.
- **Auth**: generic login errors, rate limit (5 failures / 15 min per identifier, 20 / 15 min per IP),
  admin TOTP MFA (AAL2 required by RLS for admin writes), session expiry, suspended accounts blocked
  in RLS helpers as well as at login. Passwords handled only by Supabase Auth (bcrypt); never logged.
- **Input validation**: Zod on the client, SQL checks + RPC validation on the server.
- **QR tokens**: 128-bit random, stored hashed, single use, time-window checked server-side.
- **Files**: private bucket, mime/size allow-list (jpeg/png/webp ≤ 5 MB), signed URLs (short expiry),
  path scoped by compound/villa.
- **Audit log**: append-only, hash-chained rows; update/delete revoked and blocked by trigger.
- **Retention**: `app.apply_retention()` runs daily (pg_cron `mohaya-retention`, 03:41 Riyadh) using the
  `retention.days` setting (defaults: finished visits 365 days, identity fields and mobile erased 90 days
  after a visitor's last visit, notifications 90 days). Visitors still inside are never touched; each run
  is audited with counts only.
- **Headers** (`public/_headers`, served by Cloudflare Pages; `vite preview` serves the same set):
  strict CSP (no inline or eval scripts; only `'wasm-unsafe-eval'` + `blob:` workers for on-device OCR;
  network only to self and the Supabase project), HSTS, nosniff, `X-Frame-Options: DENY` +
  `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy (camera on self only), COOP.
  Visitor pass pages: `no-referrer` + `no-store`. The whole e2e suite runs under this CSP and records
  any violation.
- **Throttling**: login (per IP and per account), registration, staff creation (30/h per compound) and
  guard identity lookups/delivery-worker registration (60 per 10 min per guard, against enumeration).
- **Service worker** caches the app shell and static assets only; all API traffic network-only.

## Privacy / PDPL
Synthetic data only until Mohaya Compound confirms PDPL compliance, authority for identity-document
processing, and the data-hosting location. The stack is portable to self-hosted Supabase in Saudi Arabia.

## Phase 9 review (2026-12-11, staging, synthetic data)
- Only `app.secrets` and `app.status_transitions` lacked RLS; neither has grants and the `app` schema is
  not exposed. RLS is now enabled on both anyway.
- No table grants to `anon`; the only authenticated table write is deleting one's own push subscription.
- Every `SECURITY DEFINER` function pins `search_path`; the only anon-callable function is `get_pass`
  (opaque token in, no personal data out beyond the pass itself).
- Storage bucket `maintenance` is private, 5 MB, jpeg/png/webp only.
- `npm audit --omit=dev`: 0 vulnerabilities. No secrets in the repository.
- Open: Supabase "leaked password protection" is off (a paid-plan feature, so left off); identity HMAC
  key not set on staging (identity capture stays disabled anyway).

## Secrets checklist
- [x] `.env*` ignored by git
- [x] Edge Function secrets live only in Supabase (see `DEPLOYMENT.md` §1.5); Web Push keys are generated in the database
- [x] Staging demo passwords rotated away from the public seed password (2026-12-11), refresh tokens revoked
- [ ] `IDENTITY_HMAC_KEY` / `IDENTITY_ENC_KEY` set on staging (only needed before identity capture is approved)
- [ ] Staging admin enrols MFA at next sign-in
- [ ] Rotation: to rotate a function secret, set the new value in Supabase → Edge Functions → Secrets (functions
  pick it up on the next cold start). Rotating `IDENTITY_HMAC_KEY` invalidates identity lookups and needs a
  re-hash plan, so do it only with a migration.
