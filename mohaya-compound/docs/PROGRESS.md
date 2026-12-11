# Progress

Phases follow `docs/REQUIREMENTS.md` §31. Each phase starts only after the product owner approves it,
and each page is built only after its design screenshot is approved.

| # | Phase | Status |
|---|---|---|
| 1 | Architecture, requirements, design system, project setup | ✅ Done — awaiting approval to start Phase 2 |
| 2 | Database, authentication, authorization | ⏳ Not started |
| 3 | Homepage, login, registration, role dashboards | ⏳ |
| 4 | Delivery management, express entry/exit | ⏳ |
| 5 | Visitor invitations, QR management | ⏳ |
| 6 | Maintenance management | ⏳ |
| 7 | Notifications, PWA, synthetic-data OCR | ⏳ |
| 8 | Admin reporting and analytics | ⏳ |
| 9 | Security, responsive, accessibility, performance testing | ⏳ |
| 10 | Free-tier staging deployment and documentation | ⏳ |

---

## Phase 1 — 2026-12-11

### Delivered
- Project scaffold in `mohaya-compound/`: Vite 8, React 19, TypeScript 6 (strict), Tailwind CSS 4,
  shadcn-style primitives (CVA + Radix Slot), Lucide, React Router 8, i18next, Supabase JS, RHF + Zod installed.
- Design tokens from the approved reference and brand palette (`src/index.css`), Noto Sans Arabic self-hosted.
- Components: Button, Input/Textarea, Field (accessible label/hint/error), Card, StatTile, Badge, Alert,
  Logo/Brand, DesertArt (reference illustration as React SVG), LanguageSwitch, OfflineBanner, PageLoader.
- i18n: Arabic default (RTL), English (LTR), instant switch, persisted in localStorage, `<html dir/lang>` updated.
- Helpers: Asia/Riyadh date/time formatting, Arabic-digit normalisation, Saudi mobile normalisation,
  identity masking, visit timer thresholds (delivery 15/25 min).
- Living design-system page at `/design-system`.
- Docs: CLAUDE.md, README.md, REQUIREMENTS, DESIGN-SYSTEM, ARCHITECTURE, DATABASE-ERD (planned),
  SECURITY, DEPLOYMENT (placeholder for Phase 10), TEST-PLAN, PROGRESS.

### Tests (run 2026-12-11 in the cloud container)
- `npm run typecheck` — pass.
- `npm test` (Vitest) — 2 files, 9 tests, all pass.
- `npm run test:e2e` (Playwright, Chromium; 320×568, iPhone 13 390×844, 768×1024, 1440×900) — 12 tests, all pass:
  no horizontal overflow in ar/en, correct `dir`, buttons ≥ 44px.
- `npm run build` — pass.

### Issues found and fixed
- Illustration overflowed by 2px at 320px width (min-height forced width above the container). Fixed.
- Directional arrow was flipped twice in RTL. Fixed.

### Notes for next phase
- Docker is not available in the cloud container, so the Supabase CLI local stack can't run here.
  Phase 2 will test migrations and RLS against local PostgreSQL 16 with an `auth` schema shim, and
  Edge Functions with Deno tests. A free Supabase project is only needed for staging (Phase 10) —
  owner approval will be requested before creating it.
