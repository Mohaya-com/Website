# مجمع المحيا السكني — Mohaya Compound

Smart residential management system: visitor invitations and QR passes, express delivery entry/exit,
maintenance requests, notifications and admin reporting. Arabic (default, RTL) and English.

> Status: **Phase 1 of 10 complete** (setup + design system). See [docs/PROGRESS.md](docs/PROGRESS.md).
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

## Documentation
[Requirements](docs/REQUIREMENTS.md) · [Design system](docs/DESIGN-SYSTEM.md) · [Architecture](docs/ARCHITECTURE.md) ·
[Database ERD](docs/DATABASE-ERD.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) ·
[Test plan](docs/TEST-PLAN.md) · [Progress](docs/PROGRESS.md) · [Agent guide](CLAUDE.md)
