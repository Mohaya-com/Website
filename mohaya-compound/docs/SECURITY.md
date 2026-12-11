# Security & Privacy

Status: database, RLS, auth functions, identity protection and audit chain are implemented (Phase 2).
Headers, retention jobs, storage and service-worker controls land in later phases (see `PROGRESS.md`).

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
- **Retention**: settings-driven purge job (default: visit records 12 months, identity ciphertext
  deleted 90 days after last visit, notifications 90 days).
- **Headers** (Cloudflare `_headers`): CSP, HSTS, X-Content-Type-Options, Referrer-Policy,
  Permissions-Policy (camera only on self), `Cache-Control: no-store` for HTML.
- **Service worker** caches the app shell and static assets only; all API traffic network-only.

## Privacy / PDPL
Synthetic data only until Mohaya Compound confirms PDPL compliance, authority for identity-document
processing, and the data-hosting location. The stack is portable to self-hosted Supabase in Saudi Arabia.

## Secrets checklist
- [x] `.env*` ignored by git
- [ ] Edge Function secrets set via `supabase secrets set`
- [ ] Rotation procedure documented in `DEPLOYMENT.md`
