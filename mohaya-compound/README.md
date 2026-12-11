# مجمع المحيا السكني — Mohaya Compound

Smart residential management system: visitor invitations and QR passes, express delivery entry/exit,
maintenance requests, notifications and admin reporting. Arabic (default, RTL) and English.

> Status: **all 10 phases built** (2026-12-11). Staging runs on free Supabase with synthetic data; the web app
> deploys to Cloudflare Pages once the owner connects the repository (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
> **Not production ready**: PDPL legal approval, real-device testing, an independent security review and a
> deployment validation are still required. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Local installation
Requirements: Node.js 22+, npm 10+. Optional: PostgreSQL 16+ (database tests), Supabase CLI + Docker (full
local backend).

```bash
git clone https://github.com/mohaya-com/website.git
cd website/mohaya-compound
npm ci
cp .env.example .env.local
```
Fill `.env.local`:
- **Against staging:** `VITE_SUPABASE_URL=https://pwhbdkrtgtnmjthktvbu.supabase.co` and the project's
  publishable/anon key (Supabase → Project Settings → API). Never the service-role key.
- **Fully local (Docker):** `supabase start`, `supabase db reset` (migrations + synthetic seed), `supabase functions serve`,
  then use the URL and anon key that `supabase status` prints. Set function secrets in `supabase/functions/.env`
  (`APP_ENV=development` allows a built-in development HMAC key).

```bash
npm run dev            # http://localhost:5173 (Edge Functions allow this origin by default)
```
Demo accounts are synthetic (see `supabase/seed.sql`). Staging passwords may differ from the seed: ask the
project owner.

Database tests without Docker: start any PostgreSQL 16+ (default `postgres://postgres@localhost:54329/postgres`,
override with `DATABASE_URL`) and run `npm run test:db`. E2E tests build the app against a mocked backend:
`npm run test:e2e` (first run `npx playwright install chromium`).

## Scripts
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run typecheck` | TypeScript (strict) |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright e2e against a mocked backend (builds and serves on :4175; includes accessibility and CSP checks) |
| `npm run build` | Production build to `dist/` |
| `scripts/backup.sh` / `scripts/restore-test.sh` | Logical backup of a Supabase database and a verified restore into a throw-away local database (`docs/BACKUP.md`) |
| `npm run test:db` | Recreates a local test DB (plain PostgreSQL + auth shim), applies migrations + seed, runs RLS/DB tests. Set `DATABASE_URL` to an admin connection, default `postgres://postgres@localhost:54329/postgres` |

## Database
Migrations in `supabase/migrations`, synthetic seed in `supabase/seed.sql`, Edge Functions in
`supabase/functions`. With Docker: `supabase start && supabase db reset`. Without Docker:
`npm run test:db` uses any local PostgreSQL 16.

## Documentation
[Requirements](docs/REQUIREMENTS.md) · [Design system](docs/DESIGN-SYSTEM.md) · [Architecture](docs/ARCHITECTURE.md) ·
[Database ERD](docs/DATABASE-ERD.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) ·
[Test plan](docs/TEST-PLAN.md) · [Backup and restore](docs/BACKUP.md) · [Quality review](docs/QUALITY-REVIEW.md) ·
[Progress](docs/PROGRESS.md) · [Agent guide](CLAUDE.md)

User guides (Arabic and English): [Administrator](docs/guides/admin-guide.md) ·
[Resident](docs/guides/resident-guide.md) · [Security guard quick reference](docs/guides/guard-quick-reference.md)
