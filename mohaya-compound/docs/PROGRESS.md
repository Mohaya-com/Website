# Progress

Phases follow `docs/REQUIREMENTS.md` §31. Each phase starts only after the product owner approves it,
and each page is built only after its design screenshot is approved.

| # | Phase | Status |
|---|---|---|
| 1 | Architecture, requirements, design system, project setup | ✅ Done (approved 2026-12-11) |
| 2 | Database, authentication, authorization | ✅ Done — awaiting approval to start Phase 3 |
| 3 | Homepage, login, registration, role dashboards | ⏳ |
| 4 | Delivery management, express entry/exit | ⏳ |
| 5 | Visitor invitations, QR management | ⏳ |
| 6 | Maintenance management | ⏳ |
| 7 | Notifications, PWA, synthetic-data OCR | ⏳ |
| 8 | Admin reporting and analytics | ⏳ |
| 9 | Security, responsive, accessibility, performance testing | ⏳ |
| 10 | Free-tier staging deployment and documentation | ⏳ |

---

## Phase 2 — 2026-12-11

### Delivered
- **Migrations** (`supabase/migrations`, 5 files): all 21 required tables with UUID keys, foreign keys
  (composite `(compound_id, villa_id)` keys so rows can't point at another compound's villa), unique,
  partial-unique and check constraints, search indexes, `updated_at` triggers.
- **Controlled status transitions**: `app.status_transitions` table + trigger on every status column
  (accounts, registrations, visits, invitations, maintenance). Closed visits are immutable (no second check-out).
- **Duplicate prevention**: one active primary resident per villa, one pending registration per villa/profile,
  one open visit per person, unique identity HMAC per compound, idempotency keys (`client_request_id`),
  unique invitation token hash, notification dedupe keys.
- **RLS** on all 21 tables, table privileges revoked, read-only grants (column-limited for identity data),
  writes only through `SECURITY DEFINER` RPCs. Helpers read roles from the database, not from JWT claims.
  Residents: own villa only. Guards: compound visits/visitors, no maintenance, no resident profiles.
  Admins: compound data, **only with MFA (AAL2)**. Suspended/pending accounts lose access immediately.
- **Audit log**: append-only (update/delete/truncate blocked by trigger), SHA-256 hash chain,
  `verify_audit_chain()` detects tampering.
- **Notifications**: `app.notify` writes the in-app notification and the push outbox row in the same
  transaction, deduplicated.
- **RPCs**: `register_resident`, `review_registration`, `set_account_status`, `create_staff_profile`,
  `resolve_login`, `rate_limit_hit/reset`, `my_context`, `mark_notifications_read`,
  `save_push_subscription`, `update_setting`, `set_preferred_language`.
- **Edge Functions** (Deno, `supabase/functions`): `auth-login` (villa no. / employee ID / username →
  session; same error and similar timing for unknown account and wrong password; account state shown only
  after a correct password; rate limits 20/15 min per IP and 5/15 min per account), `auth-register`
  (validation, identity HMAC + AES-GCM, rollback of the auth user on failure, never confirms an identity
  number is known), `admin-create-staff` (admin + MFA only; authorization decided by the database).
- **Synthetic seed**: compound, 120 villas, 7 maintenance categories, settings (visit thresholds 15/25 min,
  identity capture disabled, admin MFA required), demo admin/2 guards/4 residents (active, pending,
  suspended), 3 delivery workers, 2 visits, 3 technicians. All data fictitious (IDs start with 9).

### Demo accounts (synthetic, password `Mohaya!2026`)
| Role | Login |
|---|---|
| Admin | username `admin.demo` (MFA enrolment required on first login) |
| Guard | `guard.demo` or employee ID `G-1001`; `guard.night` / `G-1002` |
| Resident | villa `12`, villa `27`; villa `45` = pending; villa `60` = suspended |

### Tests (run 2026-12-11 in the cloud container)
- `npm run test:db` — PostgreSQL 16 + auth shim, all migrations + seed applied cleanly; **4 files, 49 tests pass**:
  anonymous denial (7 tables), villa isolation, column privileges, no direct writes, suspended/pending access,
  guard scope, admin MFA gate, compound isolation, login resolution, rate limiting, registration
  workflow (submit → approve/reject → access), duplicate refusals, staff creation, invalid transitions,
  double check-out, duplicate active visit, duplicate primary resident, check constraints, notification
  dedupe, audit append-only, hash-chain tamper detection.
- `npm test` — **34 unit tests pass** (Phase 1 tests + login/register handlers, identity HMAC/AES-GCM,
  HMAC matches pgcrypto value from the database).
- `deno check` of all three Edge Functions — pass. `npm run typecheck` — pass.
- Not yet run: Edge Functions against a live Supabase Auth server (needs Docker or a cloud project).
  They will be exercised end-to-end in Phase 3 once a Supabase project is available.

### Issues found and fixed
- Audit hash used `created_at::text`, which depends on the session time zone, so verification could fail
  from another session. Switched to epoch seconds.
- `app.assert_transition` was not `SECURITY DEFINER`, so service-role updates would have failed to read
  the transition table. Fixed.
- Removed `FORCE ROW LEVEL SECURITY`: on hosted Supabase it would also block the definer functions.
- Staff creation now runs the RPC with the caller's JWT so the database (incl. MFA) decides, instead of
  trusting an actor ID passed by the Edge Function.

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
