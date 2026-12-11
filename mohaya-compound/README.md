# مجمع المحيا السكني — Mohaya Compound

Smart residential management system: visitor invitations and QR passes, express delivery entry/exit,
maintenance requests, notifications and admin reporting. Arabic (default, RTL) and English.

> Status: **Phase 9 of 10 complete** (security, responsive, accessibility and performance testing with fixes; admin management of villas, residents, staff, registrations and settings, admin reports, logs, alerts, audit and CSV export, notifications, push, installable app, synthetic-data ID scan, maintenance, visitor passes, deliveries and express entry/exit, setup, design system, database, auth, homepage, login, registration, role dashboards; free staging project with synthetic data). See [docs/PROGRESS.md](docs/PROGRESS.md).
> Not production ready. Synthetic data only.

## Quick start
```bash
cd mohaya-compound
npm install
cp .env.example .env.local     # Supabase values are needed from Phase 2
npm run dev                    # http://localhost:5173  (design system at /design-system)
```

## Scripts
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run typecheck` | TypeScript (strict) |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright e2e (builds and serves on :4173) |
| `npm run build` | Production build to `dist/` |
| `npm run test:db` | Recreates a local test DB (plain PostgreSQL + auth shim), applies migrations + seed, runs RLS/DB tests. Set `DATABASE_URL` to an admin connection, default `postgres://postgres@localhost:54329/postgres` |

## Database
Migrations in `supabase/migrations`, synthetic seed in `supabase/seed.sql`, Edge Functions in
`supabase/functions`. With Docker: `supabase start && supabase db reset`. Without Docker:
`npm run test:db` uses any local PostgreSQL 16.

## Documentation
[Requirements](docs/REQUIREMENTS.md) · [Design system](docs/DESIGN-SYSTEM.md) · [Architecture](docs/ARCHITECTURE.md) ·
[Database ERD](docs/DATABASE-ERD.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) ·
[Test plan](docs/TEST-PLAN.md) · [Progress](docs/PROGRESS.md) · [Agent guide](CLAUDE.md)
