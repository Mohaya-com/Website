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
| 6 | Maintenance management | ✅ Done (approved 2026-12-11) |
| 7 | Notifications, PWA, synthetic-data OCR | ✅ Done (approved 2026-12-11) |
| 8 | Admin reporting and analytics, plus admin management screens | ✅ Done (approved 2026-12-11) |
| 9 | Security, responsive, accessibility, performance testing | ✅ Done (2026-12-11); real-device checks open |
| 10 | Free-tier staging deployment and documentation | ✅ Done (2026-12-11) except the Cloudflare Pages connection, which needs the owner's account |

---

## Phase 10 — Free-tier staging deployment and documentation — 2026-12-11

Approved 2026-12-11 (together with the profile and privacy designs).

### Delivered
- **Staging deployment guide** (`docs/DEPLOYMENT.md`): Supabase setup, Edge Function `verify_jwt` settings and
  secrets, Cloudflare Pages build settings (root `mohaya-compound`, `npm run build`, output `dist`, env vars),
  CORS step, post-deploy checklist, cron jobs, free-tier limits (checked against Cloudflare's and Supabase's
  documentation on 2026-12-11).
- **CI**: `.github/workflows/mohaya-compound.yml` runs typecheck, unit tests, `npm audit`, the database tests
  (PostgreSQL 16 service) and the e2e suite, and fails on any CSP violation. Free GitHub-hosted runners, no secrets.
  **It has not run yet**: GitHub refused to start the jobs because the repository owner's account is locked for a
  billing issue (annotation on run 48870461091). Public repositories get free Actions minutes once the lock is
  cleared; nothing needs to be bought for this workflow.
- **Backup and restore** (`docs/BACKUP.md`, `scripts/backup.sh`, `scripts/restore-test.sh`): logical dumps of
  `public` + `app` and the auth accounts with a row-count manifest; restore test into a throw-away database that
  checks row counts, the audit hash chain, RLS and anon grants. Run 2026-12-11 on the synthetic database:
  24 tables matched, audit chain ok, 0 tables without RLS, 0 anon grants, **passed**.
- **Guides**: local installation (README), administrator, resident and security-guard quick reference
  (`docs/guides/`, Arabic and English), security documentation updated (`docs/SECURITY.md`).
- **Final quality review** (`docs/QUALITY-REVIEW.md`, §34): scores per area with evidence, weakest areas, and the
  critical/high list. Fixed in this phase: role-area placeholder pages removed (unknown paths now return to
  the role's home), staging demo passwords rotated (repository is public; owner decision), refresh tokens revoked.

### Not yet / owner actions
- **Cloudflare Pages**: connect the repository in the owner's Cloudflare account (`docs/DEPLOYMENT.md` §2), then
  add the `pages.dev` URL to the `ALLOWED_ORIGINS` Edge Function secret (Claude can set it once the URL exists).
- Enrol MFA for the staging admin at first sign-in. New staging passwords are in the project's private files.
- Take a backup of the staging project from an approved machine (`scripts/backup.sh`) and run the restore test.
- Before production: PDPL approval, real-device tests, independent security review, managed backups.

---

## Profile and privacy pages — 2026-12-11

Designs approved 2026-12-11 (`/mnt/project-files/designs/phase10/`, 4 screens) before they were built.

### Delivered
- **Resident profile** (`/resident/profile`, replaces the placeholder): name, villa, mobile and masked ID
  (last 4) read-only, with a note that changes go through management; language choice (also saved on the
  account for notifications via `set_preferred_language`); push notifications card; privacy link; sign out.
- **Password change**: new Edge Function `change-password` (verify_jwt on). It checks the current password on
  the server (a short-lived sign-in that is revoked right away), enforces the password policy, refuses reusing
  the same password, is limited to 5 attempts per 15 minutes per user, updates the password with the admin
  API and writes `account.password_changed` to the audit log (`log_password_change`, service role only).
  Success is shown only after the server confirms.
- **Privacy policy** (`/privacy`, public, ar/en): who is responsible, what is collected, why, who can see it,
  retention periods, protection, PDPL rights, contact. Marked as a **draft for legal review**; it is not
  approved policy text.

### Tests (run 2026-12-11)
- `npm run test:db` — 112 pass (2 new: audit entry without password data; not callable by app users).
- `npm test` — 67 pass (5 new for change-password: success path, wrong password changes nothing, caller
  required, validation, per-user throttle).
- `npm run test:e2e` — 348 pass, 56 skipped by design (profile, password change states, language saving,
  privacy page in ar/en, footer link; axe checks now include both pages). No CSP violations.
- Staging: migration `password_change` applied, `change-password` deployed. Live: no token → 401; synthetic
  resident with a wrong current password → `WRONG_PASSWORD` (password unchanged); weak new password → 400.

---

## Phase 9 — Security, responsive, accessibility, performance — 2026-12-11

Approved 2026-12-11. All checks below ran in the cloud container against synthetic data; numbers are from
those runs. Real phones, screen readers and an independent security review are still needed before any
production claim.

### Responsive (Playwright sweep, mock backend)
- 34 screens × 12 viewports (320×568 up to 1920×1080) in Arabic, plus 4 in English: 544 page loads.
- Found and fixed: 25 px horizontal overflow on the resident dashboard and deliveries at 320 px; touch targets
  under 44 px (admin menu button 22 px, logo links 40 px, home nav and footer links, register login link,
  brand links 38 px, maintenance reference links 29 px).
- Final sweep: 0 overflow, 0 console/page errors, 0 offscreen content. Remaining sub-44 px target: the privacy
  link inside the register consent sentence (inline text links are exempt under WCAG 2.5.8).

### Accessibility (axe-core, WCAG 2.0/2.1/2.2 A + AA)
- 136 scans (all screens, Arabic and English, 390 px and 1440 px).
- Found and fixed: accessible names that didn't contain the visible label (language switch, brand links;
  106 findings), colour contrast of the success and error colours (now 5.19:1 and 5.31:1 on ivory).
- Final scan: 0 violations. A smaller version runs in the repo: `tests/e2e/a11y.spec.ts` (22 screens × ar/en,
  at 320 px and 1440 px).
- Lighthouse accessibility score 100 on home, login and register.

### Security
- **Headers** (`public/_headers`, Cloudflare Pages): strict CSP, HSTS, nosniff, frame denial, Referrer-Policy,
  Permissions-Policy, COOP; pass pages are `no-referrer` + `no-store`. `vite preview` serves the same headers,
  so the whole e2e suite runs under the production CSP and records violations: none. `tests/e2e/csp.spec.ts`
  checks the headers. Zod's eval probe (blocked by the CSP) is switched off (`z.config({ jitless: true })`).
- **Throttling**: guard identity lookups and delivery-worker registration limited to 60 per 10 minutes per
  guard (limits guessing of identity numbers). Deployed to staging (`delivery-worker` v2).
- **Data retention** now enforced: `app.apply_retention()` daily via pg_cron (03:41 Riyadh) using the admin's
  retention settings; audited with counts only. RLS also enabled on the two internal `app` tables.
- Staging review (SQL, advisors): no anon table grants; one authenticated table write (own push
  subscription delete); all `SECURITY DEFINER` functions pin `search_path`; only `get_pass` is anon-callable;
  private storage bucket with type/size limits; audit chain intact. `npm audit --omit=dev`: 0 vulnerabilities.
  No secrets in git. `.env.example` no longer lists VAPID keys (they are generated inside the database).

### Performance
- Vendor code split into long-cached chunks (react, supabase, i18n). First load of the app shell: about 224 kB
  of gzipped JS + 12 kB CSS. The QR scanner (125 kB gz) and OCR load only when a guard opens them.
- Lighthouse (simulated slow 4G, mid-range phone, brotli like Cloudflare): home 84, login 83 performance;
  best practices 100; CLS 0; total blocking time 70–90 ms. LCP is 3.8–4.2 s under that throttling.
- Database load test (local Postgres 16, 200,000 synthetic visits, 50,000 notifications): admin dashboard
  19 ms, visit log page 39 ms, search over a year 305 ms, deep page 241 ms, 90-day CSV export 112 ms, guard
  dashboard 2.5 ms, retention run 82 ms. **Found and fixed:** the yearly report took 27.8 s (a scan per day);
  rewritten to aggregate once: 0.41 s for a year, 56 ms for 30 days, identical output.
- Performance advisor: `auth.uid()` in 7 policies now evaluated once per query, a duplicate index dropped,
  4 missing indexes added.

### Tests (run 2026-12-11)
- `npm run test:db` — 110 pass (3 new for retention: deletes only old finished data, erases stale identity
  data but not for visitors inside, respects settings and is not callable by clients).
- `npm test` — 62 pass (1 new: the identity lookup throttle). `npm run typecheck` / `npm run lint` — pass.
- `npm run test:e2e` — 308 pass, 48 skipped by design (44 new accessibility checks run on 2 of 4 viewports).

### Not yet / notes
- Migration `20261211001300_hardening.sql` is on staging. The performance part went through the MCP; the
  retention part (it contains `DELETE`) was run by the product owner in the Supabase SQL editor, because the
  MCP confirmation box closed by itself. Verified afterwards: function present, cron job scheduled
  (`41 0 * * *` UTC), not executable by `anon`/`authenticated`, duplicate index gone.
- Supabase leaked-password protection is off (it needs a paid plan). `IDENTITY_HMAC_KEY` is not set on
  staging; identity capture stays disabled.
- The synthetic test push subscription (`user_agent = 'synthetic-test'`) is still on staging.
- Real-device testing (camera QR scan, OCR, push, install, VoiceOver/TalkBack) remains open.

---

## Phase 8b — Admin management screens — 2026-12-11

Approved as its own step before Phase 9. Designs approved 2026-12-11 (`/mnt/project-files/designs/management/`,
10 screens) before the screens were connected to the database.

### Delivered
- **Registration approvals** (`/admin/registrations`): pending / approved / rejected tabs, masked ID (last 4
  digits only), mobile, submitted time. Approval asks for confirmation; rejection needs a reason that is sent
  to the applicant. A request for a villa that already has an active resident is flagged and can't be approved.
  Reviewer and note are shown in the history.
- **Villas** (`/admin/villas`): totals, filters (with resident, no resident, awaiting approval, inactive),
  search by number or resident, pagination. Add many villas at once ("121-125, 130", Arabic digits accepted,
  max 200). A villa can only be deactivated when it has no resident and no pending request.
- **Residents** (`/admin/residents`): search by name, villa or mobile; suspend (reason required, kept in the
  audit log) and reactivate. Pending applicants are not listed here; they go through the approval center.
- **Guards and admins** (`/admin/guards`): list by role, suspend/reactivate (never yourself), and create new
  guard or admin accounts. Creation runs in the `admin-create-staff` Edge Function: the service key stays on
  the server, the profile is created with the caller's token so the database checks admin + MFA, and the auth
  user is removed if anything fails. Rate limited (30 per hour per compound). New admins must set up MFA.
- **Settings** (`/admin/settings`): visit timers (warning/alert per visit type), maximum pass validity, optional
  delivery form fields, data retention. Each section saves on its own and shows success only after the server
  confirms. Every value is validated in the database (`app.valid_setting`) and every change is audited with
  old and new values. Identity capture and admin MFA are shown as locked: only the operator can change them.
- New migration `20261211001200_management.sql`; `set_account_status` now requires a suspension reason and only
  switches active ↔ suspended; `update_setting` accepts only the four editable keys.

### Tests (run 2026-12-11)
- `npm run test:db` — 107 pass (6 new: every function refuses resident, guard, admin without MFA and anon;
  villa counts/order/search/add/deactivate rules and audit; resident list/search/suspend reason; approval
  center conflict flag and history; staff list and self-protection; settings validation, locked keys, audit).
- `npm test` — 61 pass (5 new for staff account creation: normalization, access checks before any user is
  created, input validation, cleanup on failure, rate limit). `npm run typecheck`, `npm run lint` — pass.
- `npm run test:e2e` — 260 pass, 4 skipped by design (28 new across 4 viewports).
- Staging (live, synthetic): migration applied and `admin-create-staff` deployed. As the synthetic admin with
  MFA (inside a rolled-back transaction): villa counts (120), residents (3), search, pending requests (1), staff
  (3), settings, and adding villas all returned correct data, and nothing was left behind. Resident, guard and
  admin without MFA got `FORBIDDEN`; turning on identity capture was refused; an out-of-range value got
  `INVALID_SETTING`. Edge function: no token → 401; signed-in guard → 403 and no auth user was created;
  invalid input → 400. Security advisors: only the expected findings.

### Not yet / notes
- Creating a staff account end to end on staging needs an admin signed in with MFA (TOTP); this was covered
  by unit and e2e tests, not live.

---

## Phase 8 — 2026-12-11

Scope (product owner decision): reports and charts, visitor and delivery logs, security alerts, audit log
and CSV export. Villas, residents, guard accounts (with `admin-create-staff`), the registration approval
center and settings follow as their own step before Phase 9. Designs approved 2026-12-11
(`/mnt/project-files/designs/phase8/`, 8 screens).

### Delivered
- **Reports** (`/admin/reports`): date presets (today, 7 days, 30 days, this month) and a validated custom
  range (Riyadh calendar days, max 366). KPI cards (visitors, deliveries, technicians, overdue, average
  delivery and visit time, unconfirmed deliveries, alerts, maintenance created/completed/urgent, average
  resolution time, satisfaction). Stacked daily chart, 24-hour pattern with the peak highlighted,
  maintenance by category, top villas. Charts are plain SVG/CSS with a screen-reader table.
- **Visitor log** and **delivery log** (`/admin/visitors`, `/admin/deliveries`): search by name or villa,
  filters (inside, exited, overdue; unconfirmed for deliveries), kind chips, server-side pagination,
  duration and resident response.
- **Security alerts** (`/admin/alerts`): open / acknowledged / resolved tabs, acknowledge and resolve through
  the existing `update_alert` function; success is shown only after the server confirms.
- **Audit log** (`/admin/audit`): hash-chain integrity banner (`verify_audit_chain`), area filter, details
  reduced to safe keys in the database (identity, mobile, token and secret keys never leave it).
- **CSV export** on every screen: fixed column lists defined in the database (no mobile numbers or identity
  data can be exported), max 5000 rows, every export written to the audit log, cells guarded against
  formula injection, UTF-8 BOM for Excel.
- All report functions are admin-only (ADMIN role + MFA) and not callable by `anon`. New migration
  `20261211001100_reports.sql` with two supporting indexes.

### Tests (run 2026-12-11)
- `npm run test:db` — 101 pass (7 new: access control for resident/guard/no-MFA admin, range rules, KPI and
  series values, log filters/search/pagination, export columns and audit entry, sanitized audit details and
  integrity, alert counts).
- `npm test` — 56 pass (5 new: CSV quoting, BOM/CRLF, formula-injection guard). `npm run typecheck` — pass.
- `npm run test:e2e` — 232 pass, 4 skipped by design (24 new across 4 viewports: report KPIs/charts/range/
  CSV without contact data, visitor log filters and paging, delivery log unconfirmed filter, resolve alert
  after confirmation, audit integrity and area filter, broken chain warning).
- Staging (live, synthetic): migration applied. As the synthetic admin with MFA: report over 30 days
  returned KPIs and a 24-hour series; delivery log, alerts, audit log (27 entries) and integrity (intact)
  returned data; a visits export returned 3 rows and wrote a `report.export` audit entry. Resident, guard
  and admin without MFA get `FORBIDDEN`; `anon` cannot execute the export. Security advisors: only the
  expected findings (admin functions are callable by signed-in users and check the role inside).

### Not yet / notes
- Management screens followed as Phase 8b (below).

---

## Phase 7 — 2026-12-11

Designs approved 2026-12-11 (`/mnt/project-files/designs/phase7/`, 9 screens).

### Delivered
- **Notification center** for all three roles (`/resident|/guard|/admin/notifications`): Today / Earlier,
  unread dots, mark one or all read, load more. Live updates through Supabase Realtime on `notifications`
  (RLS limits each user to their own rows), plus a 60 s poll and refresh on tab focus as a fallback. The
  bell badge in every shell shows the live unread count. Latin references and villa numbers are isolated
  so they never break inside Arabic text.
- **Web Push**: opt-in card per device with clear states (on, off, blocked, unsupported, iPhone needs Home
  Screen install, not configured). Outbox pipeline: `app.notify` → `notification_outbox` → statement
  trigger kicks the `push-dispatch` edge function through `pg_net`; a 1-minute `pg_cron` job retries.
  `claim_push_batch` leases rows (`FOR UPDATE SKIP LOCKED`), skips users with no device, and
  `complete_push_batch` records results with exponential backoff (fails after 5 attempts) and deletes
  endpoints that return 404/410. Payloads are generic and localized ("You have a visitor update") with an
  in-app link only: no names, villa numbers, references or identity data. Links must be in-app paths
  (`//host` blocked in the DB, the sender and the service worker).
- **Keys stay in the backend**: the dispatch secret is generated inside Postgres and the VAPID key pair is
  generated by the edge function on first run; both live in `app.secrets` (no API role can read it). The
  app fetches only the public key through `push_public_key()`. No key is in git, `VITE_*` or edge env.
- **PWA**: `vite-plugin-pwa` (injectManifest) with a custom service worker (`src/sw/sw.ts`): precache of
  the app shell (≈2 MB), SPA navigation fallback, OCR assets cached on first use, push + notification click.
  Manifest (Arabic/RTL, standalone, theme colours), 192/512/maskable/apple-touch icons. Update toast
  ("new version available → reload") and an install card (native prompt on Android/desktop, Home Screen
  steps on iPhone/iPad) shown only on the role home screens, dismissable for 14 days.
- **Offline**: the offline banner now opens the manual security procedure (paper log, call the resident,
  don't trust QR passes offline, tell the supervisor, enter the log when back online).
- **ID scan (synthetic cards only)**: on-device OCR with Tesseract.js (Arabic + English models self-hosted
  under `/ocr`, nothing goes to a third party). Camera with a card frame, or "use a photo"; the image is
  cropped, converted to grayscale in memory, read, then wiped; it is never stored or uploaded. A pure
  parser (`src/features/ocr/parse.ts`) extracts name, 10-digit ID (Saudi checksum, Arabic-Indic digits)
  and expiry (Gregorian or Umm al-Qura Hijri) with a confidence per field; low-confidence fields are
  highlighted for review, and manual entry is always available. Labelled "test cards only", states that
  reading is not document verification, and appears only when `identity.capture_enabled` is on.
- New migration `20261211001000_notifications.sql`; new edge function `push-dispatch` (`verify_jwt=false`,
  authenticated by the shared secret header).

### Tests (run 2026-12-11)
- `npm run test:db` — 94 pass (6 new: own-only listing, paging, unread count and mark-read; link rules;
  subscription save/delete isolation; outbox functions service-role only incl. key storage and public key;
  claim/skip/lease/backoff/gone-endpoint cleanup; permanent failure after 5 attempts).
- `npm test` — 51 pass (12 new: OCR parser incl. checksum, Hijri conversion, Arabic labels, low
  confidence; push payloads, link rules, result handling, secret comparison). `npm run typecheck` — pass.
- `npm run test:e2e` — 208 pass, 4 skipped by design (device-specific install tests). New: notification
  center, manifest/icons/service worker served, install card dismissal, iPhone steps only on home,
  offline procedure, ID scan hidden when capture is off, **real on-device OCR of the synthetic card
  fixture** (`tests/fixtures/synthetic-id-card.png`: name, ID and expiry read correctly, no upload
  requests), manual entry fallback. Service workers are blocked in e2e so tests stay independent.
- Staging (live, synthetic): migration applied, `pg_net` enabled, `push-dispatch` deployed. Unauthenticated
  calls get 401 (405 for GET). First run generated the VAPID keys in the backend. Two synthetic
  subscriptions pointing at a test endpoint (201 and 410): both notifications were encrypted and sent
  ~0.95 s after the insert; the 410 endpoint was removed and the 201 one marked delivered. Realtime: with
  the guard on the notification page, resident 12 created an invitation in the UI and the guard's list and
  bell (4 → 5) updated without a reload. Push card on staging reads the server public key (shows "blocked"
  in headless Chromium, as expected). Security advisors: only the expected findings; the outbox and key
  functions are not callable by app users.

### Not yet / notes
- Real push delivery to a phone (Android Chrome and an installed iPhone app, iOS 16.4+) needs a
  real-device check; headless browsers cannot grant notification permission.
- Camera capture and OCR accuracy on real synthetic printed cards need a real-device check. OCR stays
  test-only until the PDPL / identity-processing review approves real capture.
- A synthetic test subscription for resident 12 (pointing at a public test endpoint) is still on staging
  until its deletion is confirmed.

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

### Demo accounts (synthetic, seed password `Mohaya!2026`)

> Since 2026-12-11 the **staging** accounts use different random passwords (the repository is public). Ask the
> project owner; they are not in git. `Mohaya!2026` only applies to local databases built from `seed.sql`.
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

## Post-deployment requests (2026-12-11, designs approved)
- Staging frontend live on the Cloudflare Worker (https://website.ahmad-j-abubaker.workers.dev). `.env.production` carries the public URL and publishable key; `scripts/ensure-deps.mjs` installs this app's deps when Cloudflare only ran the root pnpm install.
- Invitations: after creating an invitation the resident gets "Send to visitor on WhatsApp" (wa.me to the visitor's own number) and "Send by SMS" (sms:), with the message prefilled (pass link + compound map link). Manual share/copy stays. Free, no Business API (user decision).
- Guard villa contact card: entering a villa number (visitor without invitation, delivery entry) shows active residents with name, mobile and a call button. `guard_villa_contact` RPC, guard only, every lookup audited as `villa.contact_viewed`. Migration `20261211001500_villa_contact.sql` (also adds `maps_url` to `my_context`), applied on staging.
- Delivery entry opens the ID scan immediately when identity capture is enabled; a cancelled/failed scan goes to manual entry; an already-registered ID shows a notice with the worker card. Visitor QR scanner starts the camera on open.
- Staging data: compound map link set; villas 200-400 added (old synthetic villas kept for demo accounts).
- Tests: unit 67 pass; DB tests pass incl. new `villa-contact.test.ts` (4); e2e phase3/phase4/a11y 148 pass.
- Open: WhatsApp Business (paid) alerts to villa owners awaiting decision; identity capture was enabled on staging by the owner before legal approval (synthetic IDs only).

### Delivery: WhatsApp to villa owner (2026-12-12, design approved)
- After the guard taps check-in, a wa.me chat with the villa owner (primary resident, else first resident with a valid mobile) opens automatically with a prefilled message (villa, courier name, time, link to /resident/deliveries). Free: the guard presses send in WhatsApp; no paid API.
- The done screen lists residents with WhatsApp + call buttons as a fallback when the browser blocks the automatic open (expected on some iOS Safari setups; needs real-device check).
- Tests: unit 67 pass; e2e phase4 + phase7 pass (phase7 ID-scan tests updated for the auto-opening scan sheet).

### ID scan fix: Premium Residency layout and Arabic-Indic digits (2026-12-12)
- Cause: Tesseract's Arabic model turns Arabic-Indic digits (٠-٩) into wrong Latin digits, and the parser took the employer line as the name.
- New on-device digit pass (`src/features/ocr/digits.ts`, `refine.ts`): each number word is re-read glyph by glyph against templates drawn in the browser (upscaled, tooth count settles ٢/٣); the ID is recovered through the Saudi checksum, dates through date validation.
- Parser now anchors on labels: ID after "رقم الهوية" (ignores employer ID / version), expiry after "تاريخ الانتهاء" (two fields per row), name from the Latin capitals line, never from labelled fields.
- Synthetic fixtures: `tests/fixtures/synthetic-premium-residency(-2).{html,png}`. A rotated, blurred, striped variant was also read correctly (ID and expiry) in a local check.
- Tests: unit 73 pass; e2e phase7 40 pass, 4 skipped. Real-card accuracy still needs real-device testing (synthetic data only in tests).

### Biometric sign-in with passkeys (2026-12-12, design approved)
- Uses Supabase Auth's built-in passkeys (WebAuthn; marked experimental by Supabase). No custom edge functions; the fingerprint/face never leaves the device.
- Login page: "Sign in with Face ID / fingerprint" (first on devices that enabled it; password always available). After a passkey sign-in the app checks the account is active and still asks admins for their MFA code when they have one.
- After a password sign-in on a device with a platform authenticator, a one-time sheet offers to turn it on ("Not now" is remembered per user on that device).
- Device list with add/remove: resident profile, guard home, admin settings.
- Server setup (dashboard): Authentication > Passkeys > enable; RP ID `website.ahmad-j-abubaker.workers.dev`; origins `https://website.ahmad-j-abubaker.workers.dev`.
- Tests: e2e passkey.spec (16 pass) covers the screens and calls; the WebAuthn ceremony needs a real device. Sign-ins by passkey are not yet written to the app audit log (Supabase Auth logs them).

### Security audit and ID reading upgrade (2026-12-12)
- Audit (full report in the project thread): no critical/high findings. Medium: Supabase Auth public sign-up was on; turn off "Allow new users to sign up" in the dashboard (the app's own registration uses the service role and is unaffected).
- `20261212000200_security_hardening.sql`: internal push helpers lose the default PUBLIC execute grant; `add_maintenance_attachment` checks type (jpeg/png/webp) and size (≤ 5 MB). /diag page removed.
- ID scan now reads in three layers, all on the device: (1) barcode on the card front (`barcode.ts`: native BarcodeDetector, else ZXing over overlapping regions with two binarizers; only a checksum-valid 10-digit ID is accepted); (2) TD1 MRZ on the back of the new national ID / Premium Residency (`mrz.ts`: ICAO 9303 check digits, OCR-noise tolerant; second Tesseract worker limited to A-Z, 0-9, <; region straightened by projection-profile deskew and Sauvola-binarized in `preprocess.ts`); (3) the existing front OCR, with grayscale/contrast done in pixel code instead of canvas `filter` (ignored by some iPhone Safari versions). A barcode or MRZ ID closes the scan without waiting for a second agreeing frame.
- Synthetic fixtures: `synthetic-card-front-barcode(-hard)`, `synthetic-card-back-mrz(-hard)` (hard = tilted 4°, blurred, glare, dark background).
- Tests: unit 85, db 117, e2e 408 pass (56 skipped by viewport). What real Saudi card barcodes contain still has to be confirmed on a real card by the owner.
