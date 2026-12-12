# Free-tier staging deployment

Staging = **Cloudflare Pages (free)** for the web app + **Supabase (free)** for database, auth, Edge Functions
and Realtime. Synthetic data only. No paid add-ons. Nothing here is a production deployment.

| Piece | Where | Status (2026-12-11) |
|---|---|---|
| Database, auth, RLS, cron jobs | Supabase project `mohaya-compound-staging` (`pwhbdkrtgtnmjthktvbu`, eu-central-1) | Live, all migrations applied |
| Edge Functions | same project | Live: `auth-login`, `auth-register`, `admin-create-staff`, `delivery-worker`, `change-password`, `push-dispatch` |
| Web app | Cloudflare Pages | **Not created yet**: needs the owner's Cloudflare account (steps below) |
| CI | GitHub Actions (`.github/workflows/mohaya-compound.yml`) | Typecheck, unit, database and e2e tests on every push |

## Free-tier limits that matter
- **Supabase free**: 500 MB database, 1 GB storage, 50,000 monthly active users, 500,000 Edge Function calls.
  A free project **pauses after 7 days without activity**; restore it from the dashboard. Only two free
  projects per organisation. **No downloadable backups**: use `scripts/backup.sh` (see `BACKUP.md`).
- **Cloudflare Pages free**: 500 builds per month, one build at a time, 20-minute build limit, 20,000 files,
  25 MiB per file, 100 header rules in `_headers`. The app build is ~110 files and ~2 MB.

## 1. Supabase (already done for staging)
For a new environment, in this order:
1. Create a free project (eu-central-1 or the closest approved region). Enable **pg_cron** and **pg_net**.
2. Apply every file in `supabase/migrations/` in name order (Supabase CLI `supabase db push`, or the SQL editor).
   The retention part of `20261211001300_hardening.sql` contains `DELETE` statements; run it in the SQL editor
   if a tool asks for a confirmation it can't show.
3. Load synthetic data only: `supabase/seed.sql`. Then **change every demo password** (the seed's password is
   public in this repository): Authentication → Users → each user → reset password, or ask Claude to rotate them.
4. Deploy the Edge Functions (`supabase functions deploy <name>`). `verify_jwt` must be **on** for
   `admin-create-staff`, `delivery-worker`, `change-password`; **off** for `auth-login`, `auth-register`
   (they are the sign-in/sign-up endpoints and do their own rate limiting) and `push-dispatch` (checks a
   shared secret stored in the database).
5. Edge Function secrets (Dashboard → Edge Functions → Secrets; never in git or `VITE_*`):
   - `ALLOWED_ORIGINS` = the Pages URL(s), comma-separated, e.g. `https://mohaya-compound.pages.dev`
     (plus `http://localhost:5173` for local development).
   - `IDENTITY_HMAC_KEY` = 32+ random bytes, base64. Required before identity capture can ever be enabled.
   - `IDENTITY_ENC_KEY` = 32 random bytes, base64 (AES-256-GCM).
   - Web Push keys and the dispatch secret are generated **inside the database** on first use; nothing to set.
6. Authentication settings: email confirmations off (accounts use internal addresses and are created by the
   functions), keep the default JWT expiry, add the Pages URL to *Site URL* / *Redirect URLs*.
7. Admin accounts must enrol MFA (TOTP) at first sign-in; admin data is refused without it.

## 2. Cloudflare Workers (current staging setup)
Staging runs as the Cloudflare Worker **website** with Workers Builds connected to `mohaya-com/website`:
https://website.ahmad-j-abubaker.workers.dev
1. Worker → **Settings → Build**: branch `claude/project-thread-opgijl` (or `main` after PR 19 merges), root
   directory `mohaya-compound`, build command `npm run build`, deploy command `npx wrangler deploy`.
2. `wrangler.jsonc` serves `./dist` as static assets with single-page fallback; `public/_headers` sets the CSP.
3. **Build** variables (Settings → Build → Variables and secrets, not the runtime variables), public by design:
   - `VITE_SUPABASE_URL` = `https://pwhbdkrtgtnmjthktvbu.supabase.co` (no trailing slash)
   - `VITE_SUPABASE_ANON_KEY` = the project's **publishable** key. Never the service-role key.
   - `VITE_COMPOUND_MAPS_URL` = the compound's map link (optional).
   Vite inlines these at build time, so change them and then rebuild.
4. The repo root is a pnpm workspace, so Cloudflare runs `pnpm install` there, which skips this app.
   `scripts/ensure-deps.mjs` (prebuild) runs `npm ci` in this folder when its `node_modules` is missing.
5. Add the Worker URL to the `ALLOWED_ORIGINS` Edge Function secret (comma separated, keep
   `http://localhost:5173`), otherwise sign-in requests are blocked by CORS.

Cloudflare Pages works the same way (root `mohaya-compound`, output `dist`, same variables) if preferred.

## 3. Check the deployment
- Open the Pages URL on a phone: home page loads in Arabic, the language switch works, no console errors.
- Response headers on `/` include `Content-Security-Policy`, `Strict-Transport-Security`,
  `X-Frame-Options: DENY`; `/pass/...` has `Cache-Control: no-store`.
- Sign in as the synthetic resident, guard and admin (admin: enrol MFA). Create an invitation, scan its QR on
  the guard device, check out, confirm a delivery, open a maintenance request, view reports.
- Install the app (Add to Home Screen) and enable notifications on the resident device; a guard check-in should
  produce a push notification within about a minute (the dispatch job runs every minute).
- Supabase → Advisors: no new security findings.

## 4. Scheduled jobs (pg_cron, UTC)
| Job | Schedule | Purpose |
|---|---|---|
| `mohaya-sweep-overdue` | every minute | flag overdue visits, alert guards |
| `mohaya-push-dispatch` | every minute | send queued Web Push notifications via `push-dispatch` |
| `mohaya-expire-invitations` | every 5 minutes | expire passes past their window |
| `mohaya-prune-outbox` | 03:17 daily | remove delivered push outbox rows |
| `mohaya-retention` | 00:41 daily (03:41 Riyadh) | apply the data-retention settings |

## 5. Before any production use
Not production-ready. Still required: PDPL legal review and approval of the privacy policy, approval for any
identity-document processing and the hosting location (the stack can move to self-hosted Supabase in Saudi
Arabia), real-device testing, an independent security review, a paid or self-hosted plan with real backups,
and a deployment validation run.

### Web push on iPhone (Apple push service)
Apple rejects VAPID tokens whose subject is not a valid https URL or mailto address (HTTP 403 BadJwtToken).
Set `vapid_subject` in `app.secrets` to the site's https origin, e.g.
`insert into app.secrets (key, value) values ('vapid_subject', convert_to('https://<your-site>', 'UTF8')) on conflict (key) do nothing;`
(staging: set on 2026-12-12; push-dispatch also falls back to the first https origin in ALLOWED_ORIGINS).
