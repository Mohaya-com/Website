# Deployment (free tier)

> Filled in during Phase 10. Nothing has been deployed yet.

Planned target:
- **Frontend**: Cloudflare Pages (free) — build `npm run build`, output `dist/`, SPA fallback via `_redirects`.
- **Backend**: Supabase free project (500 MB DB, 50k MAU, Edge Functions, Realtime, 1 GB storage).
  Free projects pause after 7 days of inactivity; staging only, synthetic data only.
- **Secrets**: `supabase secrets set IDENTITY_HMAC_KEY=… IDENTITY_ENC_KEY=… VAPID_PRIVATE_KEY=…`.
- **Backups**: `pg_dump` script + restore test (free tier has no PITR).

No paid add-ons are enabled. Owner approval is required before creating any cloud project.
