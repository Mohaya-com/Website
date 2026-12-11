# Progress

Phases follow `docs/REQUIREMENTS.md` §31. Each phase starts only after the product owner approves it,
and each page is built only after its design screenshot is approved.

| # | Phase | Status |
|---|---|---|
| 1 | Architecture, requirements, design system, project setup | ✅ Done (approved 2026-12-11) |
| 2 | Database, authentication, authorization | ✅ Done (approved 2026-12-11) |
| 3 | Homepage, login, registration, role dashboards | ✅ Done (approved 2026-12-11) |
| 4 | Delivery management, express entry/exit | ✅ Done (approved 2026-12-11) |
| 5 | Visitor invitations, QR management | ✅ Done (approved 2026-12-11) |
| 6 | Maintenance management | ✅ Done — awaiting approval to start Phase 7 |
| 7 | Notifications, PWA, synthetic-data OCR | ⏳ |
| 8 | Admin reporting and analytics | ⏳ |
| 9 | Security, responsive, accessibility, performance testing | ⏳ |
| 10 | Free-tier staging deployment and documentation | ⏳ |

---

## Phase 6 — 2026-12-11

Designs approved 2026-12-11 (`/mnt/project-files/designs/phase6/`, 10 screens). Guards have no access to
maintenance tickets (spec §20); they only scan a technician's gate pass like any visitor pass.

### Delivered
- Resident **My requests** (`/resident/requests`), **New request** (`/resident/requests/new`: 7 service types,
  description, normal / urgent, optional preferred appointment, up to 3 photos) and **request tracking**
  (`/resident/requests/:id`: progress steps, technician, appointment, updates, confirm fix / reopen with a
  note / 1–5 star rating / cancel while still early).
- Admin **Maintenance board** (`/admin/maintenance`: filters active, new, urgent, overdue, completed, all;
  table on wide screens, cards below), **request detail** (`/admin/maintenance/:id`: accept, assign technician
  + appointment + optional gate pass for external technicians, change status, work notes with an internal
  flag, resident contact, rating) and **Technicians** (`/admin/technicians`: add / edit / deactivate).
- Migration `0900_maintenance`:
  - `create_maintenance_request` (reference `MR-YYYY-NNNNN`, contact filled from the profile, idempotent
    request id, at most 10 open requests per villa, admins notified), `my_maintenance_requests`,
    `maintenance_request_detail` (internal notes, contact and technician mobiles are admin-only),
    `resident_maintenance_action` (confirm / reopen with note / early cancel), `rate_maintenance` (once, 1–5).
  - `admin_maintenance_list`, `update_maintenance_status`, `add_maintenance_note`, `assign_maintenance`,
    `list_technicians`, `save_technician`. Every status change goes through one function that checks the
    transition table, writes history, notifies the resident and audits.
  - Overdue: open longer than 24 h (urgent) / 72 h (normal); configurable in `maintenance.overdue_hours`.
  - Technician gate pass: an opaque pass (same token scheme as Phase 5) valid from the appointment for 8 h;
    the guard check-in records a `maintenance` visit linked to the request. Reassigning, closing or
    cancelling withdraws the pass. Technician passes are kept out of the resident's visitor list.
  - Photos: private Storage bucket `maintenance` (JPG / PNG / WebP, 5 MB), path `compound/request/file`,
    upload limited to the villa's residents, read limited to them and admins; shown through 10-minute
    signed URLs.

### Tests (run 2026-12-11)
- `npm run test:db` — 88 pass (8 new: create + idempotency, validation, access isolation incl. guards and
  AAL1 admins, early cancel, full workflow to rating, internal-note privacy, reopen, technician pass check-in
  and reuse refusal, technicians CRUD, attachment rules).
- `npm test` — 39 pass. `npm run typecheck` — pass.
- `npm run test:e2e` — 176 pass (32 new, 8 tests × 4 viewports).
- Staging (live, synthetic): resident 12 sent a plumbing request with a photo through the UI (1.8 s incl.
  upload); the photo loaded through a signed URL. Admin steps were run as SQL calls with a simulated AAL2
  admin JWT (accept → assign → internal note → in progress → completed); the resident saw the public note
  but not the internal one, then confirmed and rated 5 in the UI. A second request got an external AC
  technician with a gate pass; the guard validated and checked it in as a maintenance visit. Storage read
  check: resident 12 sees 1 photo, resident 27 and the guard see 0. `verify_audit_chain()` → intact.
  Security advisors: only the expected findings.

### Not yet / notes
- The admin screens were tested on staging through SQL with a simulated MFA session, not through a real
  TOTP sign-in in the browser (that path was verified in Phase 3).
- Photo upload from a real phone camera still needs a real-device check.

---

## Phase 5 — 2026-12-11

Designs approved 2026-12-11 (`/mnt/project-files/designs/phase5/`, 9 screens).

### Delivered
- Resident **My visitors** (`/resident/visitors`): requests from the gate (allow / decline), upcoming
  invitations (show pass, cancel), past invitations with status.
- Resident **Invite a visitor** (`/resident/visitors/new`): name, Saudi mobile, date, time (Asia/Riyadh),
  validity 2 / 4 / 8 / 24 h. Then a share panel: QR, native share, WhatsApp link (wa.me, no Business API),
  copy link.
- Public **visitor pass** (`/pass/:token`, no login, no app install): compound name, visitor, villa, visit
  window, status, Google Maps link. The QR shows only while the pass is active.
- Guard **visitor entry** (`/guard/visitor`): camera QR scan (ZXing, lazy-loaded) or manual link/code →
  validation result → confirm entry. Walk-in visitors: send an approval request to the villa, see waiting
  requests (polled every 10 s) and admit once the resident approves.
- Migration `0800_invitations`:
  - Tokens are opaque: base64url(HMAC-SHA256(invitation id, secret in `app.secrets`)), 43 chars.
    Only SHA-256(token) is stored. No personal data in the QR or URL.
  - `create_invitation` (validation, max validity from settings, no duplicates, idempotent request id,
    guards notified immediately), `my_invitations`, `invitation_token` (re-share), `cancel_invitation`.
  - `get_pass` (anon; returns only the pass fields), `validate_pass` (rejections are audited without the token).
  - `check_in_visitor` / `admit_gate_request` share one transactional admission: re-checks status and window
    under a row lock, records the visit, marks the invitation used (QR cannot be reused), notifies the resident.
    Entry opens 30 minutes before the visit start.
  - `request_gate_approval`, `decide_gate_request`, `gate_requests`; `expire_invitations` (pg_cron every 5 min).

### Tests (run 2026-12-11)
- `npm run test:db` — 80 pass (11 new: invitation creation, opaque token, validation, duplicates,
  cross-villa isolation, anon pass fields, QR validation, expired / cancelled / not-yet / unknown detection,
  QR reuse prevention, walk-in approve / decline).
- `npm test` — 39 pass. `npm run typecheck` — pass.
- `npm run test:e2e` — 144 pass (36 new, 9 tests × 4 viewports: create + share, duplicate error, approve
  gate request, cancel, public pass, unknown link, valid check-in, expired pass, reused pass refused, walk-in).
- Staging (live, synthetic users): resident 12 created an invitation (839 ms), the public pass opened without
  login, guard validated (854 ms) and checked in (865 ms); a second scan was refused as already used and the
  pass page stopped showing the QR. Walk-in for villa 27: request → resident 27 approved → guard admitted.
  Notifications carried first name and villa only. `verify_audit_chain()` → intact.
- Security advisors: only the expected findings (RPCs callable by signed-in users by design; `get_pass`
  callable by anon by design; leaked-password protection needs a paid plan).

### Not yet / notes
- Camera scanning was tested only through the manual code path in automation; it needs a real-device check.
- "Host contact number where authorized" is not shown on the pass yet; it needs a policy decision on
  which residents opt in.

---

## Phase 4 — 2026-12-11

### Delivered
- Guard **delivery entry** (`/guard/delivery`): find a returning worker (recently seen list, name search, or
  full ID number via protected lookup) → villa number (checked against the villa directory, Arabic-Indic
  digits accepted) → check-in → resident notified. New workers: name only while identity capture is off;
  ID number + expiry fields appear only when `identity.capture_enabled` is true.
- Guard **check-out / inside** (`/guard/checkout`, `/guard/inside`): search by name or villa, filter by type,
  one-tap check-out with live visit timers and "not confirmed by resident" flags.
- Resident **deliveries** (`/resident/deliveries`): active delivery with confirm / not-mine, plus history
  (entry, exit, duration, response). Worker first name only.
- Migration `0700_deliveries`: `search_delivery_workers`, `find_worker_by_identity`, `create_delivery_worker`
  (no duplicate profiles per identity HMAC), `villa_directory`, `check_in_delivery` (one transaction,
  idempotent per client request id, refuses a worker already inside), `resident_deliveries`,
  `sweep_overdue_visits` (pg_cron every minute on Supabase: one alert per overdue visit, guards notified).
- Edge Function `delivery-worker`: computes the identity HMAC / ciphertext server-side and calls the RPCs
  with the guard's own JWT. Identity numbers never reach the database, logs or URLs in plain text.

### Tests (run 2026-12-11)
- `npm run test:db` — 69 pass (11 new: search, identity lookup, no duplicates, capture switch, check-in
  idempotency, already-inside, unknown villa, role refusals, resident history scoping, overdue sweep).
- `npm test` — 39 pass (4 new for the delivery-worker handler: only the HMAC and last 4 digits leave it).
- `npm run test:e2e` — 108 pass on 4 viewports (24 new for delivery entry, check-out list, resident deliveries).
- Against staging (browser → real project, synthetic data): guard checked in a returning worker to villa 27
  (0.9 s from tap to confirmation), registered a new name-only worker, resident 27 confirmed receipt, guard
  checked the worker out (1.1 s). The pg_cron sweep raised an overdue alert for the seeded delivery and
  notified both guards. Audit hash chain verified intact.
- The spec's 5–10 s / 2–3 s targets must still be measured on real devices at the gate (Phase 9).

### Open items
- ID-number lookup on staging needs the `IDENTITY_HMAC_KEY` secret (and identity capture approval).

---

## Phase 3 — 2026-12-11

### Delivered
- Pages (each design approved before build; screenshots in the project's `designs/phase1` and `designs/phase3`):
  homepage, login (role selector, remember me, password recovery guidance), resident registration
  (consent, pending screen), MFA enrol/verify, resident / guard / admin dashboards.
- Session handling: role-guarded routes, admin forced to MFA (AAL2), session-expired notice, logout.
- App shell: bottom navigation on phones (resident, guard), icon rail on tablets, sidebar on desktop,
  admin drawer with 14 modules (modules from later phases show a "later phase" placeholder).
- RPCs: `resident_dashboard`, `guard_dashboard`, `admin_dashboard`, `respond_to_delivery`
  (received / not mine; never checks the worker out), `check_out_visit` (one tap, flags missing
  confirmation, resolves overdue alerts), `update_alert`.
- Free staging project `mohaya-compound-staging` (Supabase free plan, eu-central-1), synthetic data only:
  6 migrations applied, seed loaded (identity HMACs left empty because the staging HMAC key is a secret
  this agent never sees), `auth-login` and `auth-register` Edge Functions deployed.
  The owner's other project "meyar" was paused (owner's decision) to free the free-plan slot.

### Tests (run 2026-12-11)
- `npm run typecheck` — pass. `npm test` — 35 tests pass. `npm run test:db` — 58 tests pass.
- `npm run test:e2e` — 84 tests pass on 320 / 390 / 768 / 1440 px: public pages in ar/en without
  horizontal scroll, login validation and error handling, resident sign-in, admin redirected to MFA,
  registration flow, route protection, delivery confirmation, guard check-out, admin dashboard.
  These use a mocked backend (`tests/e2e/mock-backend.ts`); authorization itself is covered by the DB tests.
- Against the real staging project:
  - `auth-login`: villa 12, guard G-1001 and admin sign in; admin gets `mfa_required`; villa 45 →
    ACCOUNT_PENDING; villa 60 → ACCOUNT_SUSPENDED.
  - Browser (local dev server → staging): resident and guard log in and see live dashboards.
  - Admin: dashboard refused at AAL1, TOTP enrolment + verify succeeded, dashboard allowed at AAL2
    (test factor removed afterwards).
  - Role checks via SQL with simulated JWTs: resident → admin/guard dashboards refused, suspended
    resident refused, resident can't read identity columns, `anon` can execute no RPC.
  - Security advisor: only expected findings (definer RPCs callable by signed-in users, each checks
    the role inside; two service-only tables without policies).

### Issues found and fixed
- Guard dashboard overflowed horizontally at 320px after a check-out (grid columns sized to content). Fixed.
- Hosted Supabase Auth could not sign in seeded users (NULL token columns and identity timestamps). Seed fixed.

### Open items
- `IDENTITY_HMAC_KEY` (and optionally `IDENTITY_ENC_KEY`) must be set by the owner in the Supabase
  dashboard before registration works on staging. `admin-create-staff` is deployed with the admin screens (Phase 8).
- Leaked-password protection needs a paid Supabase plan; not enabled.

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
