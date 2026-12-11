# Architecture

## Overview
```
 Browser / installed PWA (React SPA, Cloudflare Pages)
   │  supabase-js (anon key + user JWT)          Web Push (VAPID)
   ▼                                                 ▲
 Supabase ───────────────────────────────────────────┤
   • Auth (email/password on synthetic internal emails, TOTP MFA for admins)
   • PostgREST → tables protected by RLS
   • RPC → SECURITY DEFINER functions = all state transitions (one transaction each)
   • Realtime → scoped channels (row filters by compound / villa)
   • Storage → private bucket for maintenance photos (signed URLs)
   • Edge Functions (Deno):
       auth-login        identifier (villa no. / employee ID / username) → session; rate limited; no enumeration
       auth-register     resident self-registration (pending approval)
       identity          HMAC lookup + AES-GCM encryption of approved identity fields
       invitation-pass   public read of a pass by opaque token (minimal fields)
       push-dispatch     drains notification_outbox → Web Push, retries with backoff
   • pg_cron (free) → overdue-visit sweep, outbox retries, retention purge
```

## Key decisions
1. **Database is the security boundary.** RLS on every application table; the frontend role can
   only `select` what RLS allows. Writes that change status go through RPC functions that check the
   caller's role/compound/villa, validate the transition and write audit + outbox rows atomically.
2. **Login by villa number / employee ID / username.** Supabase Auth needs an email, so each account
   gets an internal address `<uuid>@accounts.mohaya.invalid`. The `auth-login` Edge Function resolves the
   identifier server-side, calls the password grant itself, and always returns the same generic error and
   similar timing for unknown accounts, wrong passwords and suspended accounts. Rate limited per IP and
   per identifier (table `auth_rate_limits`).
3. **Identity numbers** are never stored in plain text. Two columns: `id_hmac` (HMAC-SHA256 with a
   server-only key, indexed, used for returning-worker lookup) and `id_ciphertext` (AES-GCM, only
   decrypted for authorised admin views), plus `id_last4` for masked display.
4. **QR passes** carry only an opaque 128-bit random token (base64url). The database stores its SHA-256
   hash. Check-in RPC validates window/status and marks the invitation used in the same transaction
   (`UPDATE … WHERE status='active' RETURNING`) so a pass cannot be reused.
5. **Notifications**: RPCs insert into `notifications` (in-app, persistent) and `notification_outbox`
   (push) in the same transaction. A unique `dedupe_key` prevents duplicates. Push payloads contain a
   title and a deep link only — no visitor names or identity data.
6. **Realtime** subscriptions are scoped: residents subscribe to their villa's rows, guards to their
   compound's active visits. Clients refetch through RLS-protected queries.
7. **Multi-compound ready**: every business row has `compound_id`; memberships link users to a
   compound with a role. The UI assumes one compound for now.
8. **Portable**: plain Postgres SQL migrations + Deno edge functions; can run on self-hosted Supabase
   in a Saudi data centre without code changes.

## Frontend structure
- Route-level code splitting (`React.lazy`) per role; guard bundle kept smallest.
- `src/services/supabase.ts` single client; `src/features/*/api.ts` typed queries/RPC calls.
- Forms: React Hook Form + Zod; the same Zod schemas mirror server-side checks.
- Layouts: `ResidentLayout`, `GuardLayout`, `AdminLayout` choose bottom-nav / sidebar by breakpoint.
- PWA: vite-plugin-pwa, app shell precache only; API responses are `NetworkOnly`.

## Local development
The Supabase CLI local stack needs Docker. Where Docker is unavailable (e.g. cloud containers),
migrations and RLS tests run against a plain PostgreSQL 16 with a small `auth` schema shim
(`supabase/tests/auth-shim.sql`) that provides `auth.users`, `auth.uid()` and `auth.jwt()`.
