# CLAUDE.md — Mohaya Compound

Guidance for AI coding agents and developers working in `mohaya-compound/`.

## What this is
A bilingual (Arabic default, RTL / English LTR) residential management PWA for Mohaya Compound:
visitors, deliveries, QR passes, check-in/out, maintenance, notifications, admin reporting.
Three roles: `RESIDENT`, `SECURITY_GUARD`, `ADMIN`. Full requirements: `docs/REQUIREMENTS.md`.

## Stack
React 19 + TypeScript + Vite, Tailwind CSS v4 (tokens in `src/index.css`), shadcn-style
components in `src/components/ui`, Lucide icons, React Hook Form + Zod, i18next.
Backend: Supabase (Postgres + RLS, Auth, Edge Functions, Realtime, Storage).
Hosting: Cloudflare Pages (free). Tests: Vitest (unit) + Playwright (e2e).

## Commands
```
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm test             # vitest
npm run test:e2e     # playwright (set PW_CHROMIUM_PATH=/opt/pw-browsers/chromium in cloud containers)
npm run build
```

## Rules (non-negotiable)
- Authorization is enforced in the database (RLS + SECURITY DEFINER RPCs) — never only in the UI.
- Every state change (check-in, check-out, invitation use, maintenance transition) goes through a
  single server-side function that runs in one transaction and validates the transition.
- Never put the service-role key, HMAC/encryption keys or VAPID private key in `VITE_*` variables or in git.
- Synthetic data only. Never commit or seed real names, IDs or phone numbers.
- No identity numbers or personal data in QR codes, URLs, push payloads, logs or analytics.
- Store UTC; display Asia/Riyadh via `src/lib/datetime.ts`.
- All user-facing text goes through i18next (`src/i18n/locales/{ar,en}.ts`); keys must match (a unit test checks).
- Use logical CSS properties (`ms-`, `me-`, `ps-`, `start-`, `end-`) so RTL/LTR both work.
- Minimum touch target 44×44 px. Respect `prefers-reduced-motion`.
- Don't show success for entry/exit until the server confirms.
- Update `docs/PROGRESS.md` at the end of each phase. Don't invent test results.

## Workflow with the product owner
Work phase by phase (see `docs/PROGRESS.md`). Before each phase, get approval. Before building any
page, share a design screenshot (mobile + desktop) and wait for approval.

## Layout
```
src/components   shared UI (ui/ = primitives, brand/ = logo + art)
src/layouts      role shells (mobile bottom nav / tablet sidebar / desktop sidebar+topbar)
src/pages        route entry points (lazy-loaded)
src/features/*   feature modules: auth, residents, security, visitors, deliveries, maintenance, admin, notifications
src/services     Supabase client + typed data access
src/lib          pure helpers (datetime, digits, visit timer)  — unit tested
src/i18n         i18next setup + locales
supabase/        migrations, edge functions, seed.sql
tests/unit       vitest      tests/e2e  playwright
```
