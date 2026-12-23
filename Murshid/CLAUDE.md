# CLAUDE.md: Murshid

Murshid is the code name of QuPetra (كيوبترا in Arabic), the product's name for users (ADR 0032, 0033).
It is a self-contained pnpm workspace inside this repository. Run every command from
`Murshid/`. The design is in `docs/ARCHITECTURE.md`, the phases in `docs/PLAN.md`, and the
decisions made while building in `docs/adr/`.

## Working agreement

- Build one phase at a time. At the end of a phase: run `pnpm check` and `pnpm e2e`, seed demo
  data, update `docs/DEMO.md`, summarize what works and what's next, then **stop for review**.
- Write tests for business logic (maturity scoring, assignment engine, SLA timers, escalation,
  RBAC, segregation of duties).
- Never hard-code secrets. Configuration goes in `.env` (gitignored); document every variable
  in `.env.example`, using obvious development placeholders.
- Ask before adding any paid third-party service.
- Demo data is fictional: "Demo Bank", invented people, `.example` email domains. Never use a
  real bank's name, branding or data.
- Never present invented regulatory text as official. Every framework item carries
  `textStatus` (`official`, `working`, `pending`).

## Stack

Node 22 · pnpm 10 · TypeScript 6 (strict) · Next.js 16 (App Router, `proxy.ts` instead of
middleware; `cookies()`, `headers()` and `params` are async) · React 19 · Tailwind 4 (CSS-first
`@theme`) · Radix (`radix-ui`) · next-intl 4 · Prisma 7 (`prisma-client` generator, output in
`packages/db/src/generated`, `@prisma/adapter-pg`) · PostgreSQL 16 + pgvector · Redis 7 ·
BullMQ · Better Auth 1.7 (+ `@better-auth/sso`, `twoFactor`) · Zod 4 · pino · OpenTelemetry
(optional) · Vitest 5 · Playwright + axe.

## Commands

```bash
pnpm dev                     # web :3100 + worker
pnpm db:bootstrap            # roles/databases/pgvector (superuser URL); once per machine
pnpm db:migrate              # apply migrations (owner role)
pnpm db:migrate:dev <name>   # new migration from schema.prisma; then add RLS policy + audit trigger by hand,
                             # and set EXPECTED_MIGRATION (packages/db/src/migrations.ts) to its name
pnpm db:seed | db:reset      # demo data | drop + migrate + seed
pnpm test                    # unit + integration (integration recreates murshid_test)
pnpm test:unit | test:integration
pnpm typecheck
pnpm lint                    # eslint + dependency-cruiser + scripts/check-rtl-classes.mjs
pnpm build && pnpm start:web # needed before pnpm e2e
pnpm e2e                     # Playwright, Arabic + English, axe
pnpm framework:import frameworks/x.yaml [--dry-run] [--tenant <slug>]
pnpm demo:totp               # current TOTP code for seeded admins
k6 run --no-usage-report load/itsm-smoke.js   # smoke run against a running, seeded app (SEED_PASSWORD set)
DATABASE_OWNER_URL=…/murshid_load pnpm load:amplify   # grow Demo Bank to 50k tasks + 100k ITSM (load DBs only)
k6 run --no-usage-report --out json=r.json load/dashboards.js && node load/by-page.mjs r.json   # docs/load/README.md
pnpm provision --tenant <slug> --name-ar … --name-en … --admin-email … --admin-name …   # real tenant, no demo data
                             # passwords from PROVISION_ADMIN_PASSWORD / PROVISION_PLATFORM_ADMIN_PASSWORD
helm lint deploy/helm/murshid …; helm template … --kube-version 1.30.0 | kubeconform -strict   # deploy/README.md
pnpm mock:integrations       # mock ServiceNow, Jira SM, Teams and Graph on :4010 (demo and Phase 6 e2e)
pnpm secrets:rotate          # re-wrap integration credentials under SECRETS_ACTIVE_KEY (docs/ops/KEY-ROTATION.md)
pnpm backup [dir] | restore <dir> --database <name> | backup:drill [--record]   # docs/ops/BACKUP-RESTORE.md
pnpm sbom                    # CycloneDX bill of materials
```

Local services in this container (Docker Hub may be rate-limited): `pg_ctlcluster 16 main start`
(port 5432) and `redis-server --port 6380 --daemonize yes`; `.env` points at them. For email,
run a Mailpit binary (`mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025`); the Phase 3 e2e
test reads its API. With `SMTP_HOST` empty, deliveries are recorded as skipped.
These services don't survive a container restart: if sign-in suddenly fails with "wrong
password" or pages return 500, check `pg_ctlcluster 16 main status` and start them again. k6
isn't installed and its GitHub releases are blocked here; build it through the Go module proxy
(`GOBIN=<dir> go install go.k6.io/k6@latest`). Evidence package PDFs need `PDF_CHROMIUM_PATH`
(here `/opt/pw-browsers/chromium`); without it a package has no PDF.

The worker runs, per active tenant, the reminders sweep (every minute), the escalations sweep (5
minutes), the deliveries sweep (every minute), the workload snapshot (23:30), evidence expiry
(07:50) and the weekly digest check (hourly). Phase 4 adds the SLA sweep (every minute), the
ITSM close sweep for resolved incidents and fulfilled requests (hourly at :10), the patch sweep
for lapsed exceptions (06:40) and ITSM reporting (03:20: this month's KPIs, and the previous
month's evidence packages on the package day). Phase 5 adds the dashboards' daily rollup
(today's rows rebuilt every 15 minutes and at 23:58) and the nightly maturity snapshot (23:55); the
worker also syncs the template library at startup. Phase 6 adds the ITSM import (checked every
5 minutes; each connection runs when its own interval is due) and the Microsoft 365 calendar
sync (every 10 minutes), and logs a sweep that fails or takes a second or more. Times are
Asia/Riyadh. Every sweep claims rows with `SKIP LOCKED` and is idempotent.

## Folder map

```
apps/web/app/(auth)          sign-in, mfa, mfa/setup, select-tenant
apps/web/app/(app)           dashboard, frameworks, advisor, assessments, maturity (heat map, controls),
                             roadmaps (goals, roadmaps), approvals; Phase 3: tasks (board, list, gantt, calendar;
                             new, [id]), my-work, evidence ([id]), team, notifications, settings/notifications;
                             admin/{users,groups,roles,sso,frameworks,audit,ai,knowledge}, forbidden; Phase 4:
                             itsm/ (overview, portal, incidents, problems, changes, cab, calendar, releases,
                             patches, catalog, requests, cmdb (+ reconcile), kb, sla, kpis; actions.ts); Phase 5:
                             reports (board dashboard, exports), studio (templates/[id], documents/[id]), inspections
                             ([id]), simulator (+ cross-impact), regulatory ([id]), admin/audit (filters, export,
                             record history); Phase 6: benchmark, admin/integrations, admin/scim; setup/ (the
                             setup wizard: frameworks, teams, documents, gaps, manual, assign; actions.ts)
apps/web/app/platform        platform admin: tenants, break-glass, benchmark (aggregates only)
apps/web/app/api             auth/[...all], v1/* (v1/evidence/[id]/file download, v1/notifications/stream SSE,
                             v1/itsm/packages/[id]/[kind], v1/itsm/sla-report; Phase 5: v1/reports/{sama,board},
                             v1/audit/export, v1/documents/[id]/file), health/{live,ready}; Phase 6: scim/v2 (Users)
apps/web/lib                 context.ts (pageContext, requirePage, actionContext), action.ts, api.ts (apiRoute; apiRawRoute
                             for files and streams), download.ts (attachment headers), i18n.ts, theme.ts (currentTheme),
                             rich.tsx (`bdi` tag for t.rich)
apps/web/messages            ar.json, en.json (keys must match and contain no dots; see lib/messages.test.ts)
apps/web/components          shell/ (app-shell: sidebar or motion tabs), dashboard/ (classic, motion, model), auth/,
                             admin/, advisor/, ai/, assessments/, maturity/, roadmaps/, approvals/, tasks/ (board,
                             gantt, calendar, assignment), evidence/, notifications/, itsm/ (ActionForm driven by field specs, *-fields.ts, kpi-card, dependency-map, month navigation),
                             reports/ (SVG charts, export links, status maps), studio/ (document body view),
                             admin/audit-table, setup/ (stepper, step forms, advice panel, state badge)
apps/worker/src/main.ts      heartbeat, outbox → BullMQ, nightly audit-chain verification, per-tenant sweeps
packages/shared/src          permissions.ts (catalogue + SYSTEM_ROLES), rbac.ts (can), sod.ts, approvals.ts (flow logic),
                             itsm.ts (state machines, priority matrix, risk scoring, CAB rules, ITSM_PERMISSIONS),
                             sla.ts (timer engine), business-time.ts (business calendars),
                             tasks.ts (state machine, refs), notifications.ts (types, channels), time.ts (zoned dates),
                             text.ts (Arabic normalization), tenant.ts, ids.ts, locale.ts
packages/integrations/src    storage/ (FileStore: fs and S3, write-once keys), mail.ts (nodemailer), ics.ts,
                             report.ts (XLSX and PDF from a report model), docx.ts (Word documents, RTL); Phase 6:
                             http.ts (the one outbound policy: HTTPS, public addresses or allowed hosts, no
                             redirects, timeout), servicenow.ts, jira.ts, teams.ts (Workflows webhook), graph.ts
                             (Microsoft 365 calendar), mocks/ (:4010)
packages/db/prisma           schema.prisma, migrations/ (SQL with RLS, triggers, functions, search indexes)
packages/db/src              client.ts (db(role)), tenant.ts (withTenant), bootstrap.ts, migrate.ts, testing.ts
packages/ai/src              providers/ (anthropic, openai-compatible, mock), embeddings/, prompts/ (versioned), redaction.ts
packages/core/src/<module>   auth, identity, audit, frameworks, platform, context, sod, jobs, health, telemetry, config,
                             logger, errors; Phase 2: ai (gateway), knowledge, advisor, assessment (maturity engine,
                             wizard, heat map), approvals, planning (goals, roadmaps, quick wins); Phase 3: tasks
                             (service, plan from roadmap, dependency graph, access, in-task help), assignment (engine,
                             team health), reminders (schedule, sweeps), evidence (service, checks), notifications
                             (notify, deliveries, email, live), digest, channels; Phase 4: itsm (incidents, problems,
                             changes, cab, releases, patches, catalog/requests, cmdb, kb, sla, bridge, kpi + kpi-calc,
                             packages, sla-report, sync adapter); Phase 5: reporting (rollups, planned curve, board
                             dashboard, SAMA and board report models, exports), templates (library in code, documents,
                             versions, tailoring, DOCX/PDF), inspection (rubric, service), simulation (completion, slip,
                             cross-impact), regulatory (updates, impacts, approval → tasks); audit also has filters,
                             record history and export; errors (arabic.ts: Arabic for every service error);
                             testing (fixtures); seed (index.ts, phase2.ts + phase2-data.ts, phase3.ts + phase3-data.ts,
                             phase4.ts + phase4-data.ts for a year of Demo Bank's ITSM, phase5.ts for documents, an
                             inspection, a fictional circular, the plan timeline and rollups, phase6 for connections,
                             imports and peer banks); Phase 6: secrets (envelope encryption, key ring, rotate CLI),
                             integrations (connections, import runs, calendar sync), benchmarking (opt-in, k ≥ 5),
                             scim (Users), setup (provision CLI); onboarding (the setup wizard: state, derived
                             document checklist, classify and upload, exemptions, tasks; advice.ts = recommendations)
packages/ui/src              tokens and both looks (styles.css) and components; client components via subpaths (@murshid/ui/dialog)
frameworks/                  sama-itgf.yaml + stub packs
e2e/                         playwright.config.ts, helpers.ts, phase1.spec.ts … phase6.spec.ts, themes.spec.ts (motion look),
                             setup.spec.ts (the wizard, as Sample Finance's admin)
load/                        k6 scripts (itsm-smoke.js, dashboards.js), by-page.mjs (per-page report); results and the
                             how-to in docs/load/
deploy/                      helm/murshid (chart: web, worker, migrate/provision/bootstrap jobs, ingress, network
                             policies, HPA, PDB), sql/bootstrap.sql (the DBA's script); docker/Dockerfile is the image;
                             single-server/ (Docker Compose with Caddy for a demo or pilot at app.qupetra.com: setup.sh
                             writes .env, manage.sh holds the owner's commands; seed/public-demo-cli.ts seeds the
                             demo on a public server, never beside a real organisation)
docs/ops/                    SINGLE-SERVER.md, INSTALL.md, UPGRADE.md, SIZING.md, BACKUP-RESTORE.md, KEY-ROTATION.md, BACKUP-DRILL.md
docs/security/               ASVS-REVIEW.md, SAMA-CSF-ALIGNMENT.md, DEPENDENCIES.md
docs/demo/                   sample evidence files for the Phase 3 demo
```

## Conventions

**Tenancy and data access**

- Every tenant query runs inside `withContext(ctx, tx => …)` (core) or `withTenant()` (db),
  which sets the transaction-local settings that RLS and the audit trigger read. Never query
  tenant tables with `db("app")` outside a context: RLS returns nothing.
- Database roles: `db("app")` at runtime; `db("platform")` for global content and tenant
  lifecycle; `db("owner")` only in migrations, the seed, tests and one-off CLIs (provision,
  secrets:rotate, framework import). The web and worker pods never get the owner URL (the Helm
  chart gives it to the jobs only), so runtime code must not call `db("owner")`.
- Cross-tenant needs go through a small `SECURITY DEFINER` function in a migration, granted
  to the role that needs it.
- New tenant table checklist: `tenant_id` column, `ENABLE ROW LEVEL SECURITY`, a
  `tenant_isolation` policy, the `app.audit_row()` trigger (with columns to redact), and a
  line in the RLS catalogue test if it's a special case. `rls.int.test.ts` fails otherwise.
- Use tagged `$queryRaw`/`$executeRaw` only (lint enforces this).
- A `LANGUAGE sql` function is checked against the schema when created; use plpgsql when it
  refers to tables that may not exist in the shadow database (e.g. `_prisma_migrations`).

**Permissions and audit**

- Services start with `requirePermission(ctx, "x:y", resource?)`. Pages use
  `requirePage(permission)`; server actions use `actionContext()`; API routes use `apiRoute()`.
  Hide buttons with `hasPermission`, but always enforce on the server.
- `requirePage(p)` accepts a grant in any scope (the page filters by scope). When the page's
  services check the permission tenant-wide, as every ITSM and KPI service does, use
  `requirePage(p, { tenantWide: true })`. Otherwise someone whose only grant is domain-scoped
  passes the page check and gets a 500 from the service.
- A service that reads nothing scoped (the advisor, in-task help) checks its permission with
  `canInSomeScope`, not `requirePermission`: a domain owner holds `advisor:use` only for their
  domains, and a tenant-wide check gave them a 500 on `/advisor`.
- Every internal role carries `itsm.request:submit` (the self-service portal); the external
  consultant doesn't. `rbac.test.ts` checks this. A new tenant gets its SLA defaults and bridge
  rules (`ensureSlaDefaults`, `ensureBridge`) in the transaction that creates it.
- Service errors are written in English. Add the Arabic for every new message to
  `packages/core/src/errors/arabic.ts`; `errors/arabic.test.ts` scans the code and fails
  otherwise (ADR 0020).
- System roles' permissions come from `SYSTEM_ROLES` in code, not the database row.
- Writes that change access (roles, SSO, break-glass) take a reason: pass
  `{ reason }` to `withContext`/`withTenant` so the audit trigger records it.
- Non-row events go through `audit(tx, ctx, {...})` → `app.audit_event()`.
- Segregation of duties: `enforceSod(tx, ctx, {...})` from `core/sod`.

**Modules**

- `core` modules import each other only through `index.ts`; `core` never imports Next.js,
  React, BullMQ or `packages/ui` (dependency-cruiser enforces this).
- Side effects across modules go through the outbox (`app.outbox_event`), relayed by the worker.
- Model calls go only through `core/ai` (`runAi`), never a provider directly: it applies the
  tenant's provider, quota, redaction and the `ai_interaction` log (ADR 0008). Prompts live in
  `packages/ai/src/prompts` with a version; bump it when the prompt or the mock output changes.
- The mock provider must stay good enough to demo every AI feature without a key.
- AI proposes, people decide (ADR 0023): tailoring is saved as a version marked as an AI
  suggestion; an inspection's score comes from the fixed rubric, never the model; gap and
  regulatory tasks are inserted only in the approval's transaction (`insertTask(…,
  { authorizedBy: "approval" })`). A new approval subject needs a default flow in
  `approvals/index.ts`, a case in `app/(app)/approvals/actions.ts` and a link in
  `approvals/page.tsx`.
- The setup wizard (ADR 0031, `core/onboarding`) is gated by `setup:run` (Tenant Admin only) and
  writes through `createEvidence(…, { authorizedBy: "setup", submit: true })` and
  `insertTask(…, { authorizedBy: "setup", requiredItems })`, because the Tenant Admin holds neither
  `evidence:submit` nor `task:create`. Its document checklist is derived on every read, never
  stored: leaf controls × the `evidenceTypes` of the maturity criteria up to
  `settings.maturity.defaultTarget`, against evidence with a `document_type`, `document_exemption`
  rows and open tasks whose required items name a type. Choices are keyed by framework and domain
  code; `settings.setup.versions` pins a version, otherwise the newest non-retired one is used.
  Recommendations (`advice.ts`) are fixed rules that return message keys (`setup.advice.*`); add a
  key to `ADVICE_KEYS`, both messages and a unit test. Document guidance quotes the pack's criteria
  with their text status, and QuPetra's general tips (`setup.tips.*`) say they are not official.
- `settings.setup.status` parses as `completed` when absent (tenants from before the wizard);
  `provision()` and the seed's Sample Finance start `pending`. The dashboard redirects a pending
  admin to `/setup` unless the `TIRYAQ_SETUP_LATER` session cookie holds the tenant id.
- Reports are built on request from a report model (`reporting/model.ts`) and never stored; every
  download writes an audit event (`report.exported`, `audit.exported`, `document.exported`).
- Dashboards read `daily_rollup` for trends (ADR 0021). Past days are never recomputed outside the
  seed. The simulator reuses the maturity engine's functions on an in-memory copy and writes
  nothing (ADR 0024).

**UI**

- Arabic first. Use logical Tailwind classes only (`ms-`, `pe-`, `start-`, `text-start`);
  `pnpm lint` rejects `ml-`, `pr-`, `left-`, `text-right` and similar.
- All UI text lives in `messages/{ar,en}.json`, with identical keys. Database text is
  `{ ar, en }` JSON; render it with `textPicker()` / `pickText()`.
- Forms that submit credentials or secrets: `method="post"` and keep the submit button
  disabled until hydrated (`useHydrated()`).
- Interactive elements whose visible text differs from their purpose: put the purpose in
  `sr-only` text next to the visible text, not in `aria-label` (axe `label-content-name-mismatch`).
- User or AI text of unknown direction: `dir="auto"` on blocks, `<bdi>` inline. Tables that can
  scroll sideways take `scrollLabel` (axe `scrollable-region-focusable`).
- A message that embeds user text (a reason, a name) wraps it in `<bdi>`: write
  `<bdi>{reason}</bdi>` in the message and render it with `t.rich(key, { …, bdi })` from
  `lib/rich.tsx`. Otherwise English text in an Arabic sentence scrambles.
- Never put margins on a `<bdi>`: it takes its direction from its content, so `me-1` lands on the
  wrong side. Put the spacing on a wrapping `<span>`. `pnpm lint` rejects it.
- A container that scrolls sideways (`overflow-x-auto`) and holds `sr-only` text needs `relative`,
  or the absolutely positioned text escapes and the whole page scrolls sideways.
- The browser gets only the message namespaces in `lib/client-messages.ts`
  (`CLIENT_MESSAGE_NAMESPACES`), not the whole catalogue. A client component that reads a new
  namespace adds it there; `lib/client-messages.test.ts` walks the client module graph and fails
  otherwise. Name the namespace literally in `useTranslations("…")`.
- Text users see names the product «كيوبترا» / "QuPetra", never Murshid or the old name Tiryaq:
  messages, emails, reports, documents, calendar and Teams text, prompts. Internal names (packages, databases,
  chart) stay `murshid`, and the cookies keep their old names (`TIRYAQ_THEME`, `TIRYAQ_SETUP_LATER`): renaming them would reset
  users' choices.
- The design is the company website's, qupetra.com (ADR 0033): cream page, ink navy, gold; Alexandria
  (`font-display`) for headings, navigation, buttons and numbers, IBM Plex Sans Arabic for text.
- The logo is the website's vectors in `components/shell/brand-art.ts`, drawn by `brand-mark.tsx` and
  `logo.tsx`: the Arabic wordmark on Arabic pages, the Latin one on English pages. Never mirror it in
  RTL (`docs/brand/README.md`). `brand-scenes.tsx` holds the website's pictures and the mark as a gauge.
- Bars and menus on navy sit inside `.nav-dark`, which turns the semantic tokens light and gold.
  `brand-gold` and `brand-cream` are for use on navy only.
- No `backdrop-filter`, `filter` or `transform` on the headers below md: any of them makes the
  header the containing block of the fixed phone menu panel, which then shrinks to a strip. The
  headers blur from md up only.
- Two looks, `classic` (the default) and `motion`, on `<html data-theme>` from the `TIRYAQ_THEME`
  cookie and `auth.user.theme` (ADR 0030). Pages use the semantic tokens (`bg-surface`,
  `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `text-accent`,
  `bg-row-hover`, `rounded-card`, `shadow-card`), never theme-specific classes; only the shell,
  the dashboard and the sign-in layout branch on `currentTheme()` (`lib/theme.ts`).
- In classic, `.surface-box` (every `Table`, the dashboard's figures) is dark navy
  and redefines the semantic colours inside it; raw text colours such as `text-navy-900` and
  `text-gold-800` are lifted to light ones there unless the same element sets a `bg-*`. So an
  element inside a table that paints its own light background must carry the `bg-*` class
  itself, next to its text colour.
- Gold is the accent; there is no teal. Small text: `gold-800` on cream, `gold-900` on
  `gold-50`/`gold-100`, `gold-500` on navy. `gold-700` only for large text and rings; `gold-600` for
  shapes, never text. Use tokens, not Tailwind's palette (`red-…`, `amber-…`, `slate-…`).
- Headings use `ui-page-title` / `ui-card-title` (via `PageHeader`, `CardTitle`), numbers `ui-num`
  (via `Stat`). Buttons and badges are pills, fields `rounded-field`; the main action of a page is
  `variant="accent"` (gold).
- No row of links or columns that hides part of itself in a sideways scroll. The ITSM sub-navigation
  shows its pages in groups that wrap (a menu button on phones); the task board is never taller than
  the window, its columns share the width and scroll on their own, and edge buttons reveal columns
  that don't fit. A dragged card is drawn in dnd-kit's `DragOverlay`, so a scrolling column doesn't
  clip it.
- Lists never render a whole table: the task views show 200 rows, team health the 50 most loaded,
  evidence 200, the audit log 50 a page. Say so on the page when the list is cut.

**Testing**

- Unit tests: `*.test.ts` next to the code. Integration tests: `*.int.test.ts`; they run
  serially against `murshid_test`, which is recreated per run. Use `@murshid/db/testing`
  helpers for fixtures.
- e2e tests share seeded data and run in one worker. Select by role and accessible name;
  `form button[type=submit]` also matches the language switcher.
- Phase 1's admin e2e test adds a role to a seeded user, so run `pnpm db:reset` before a full
  `pnpm e2e`. The Phase 2 and Phase 3 tests can be rerun on the same data (Phase 3 creates its
  own tasks and leaves the seeded demo task T-0031 alone). Phase 3 needs Mailpit running.
- `e2e/setup.spec.ts` finishes Sample Finance's setup, so it needs a fresh `pnpm db:reset` to run
  again (like Phase 1's admin test).
- Chrome puts a space around `sr-only` text in an accessible name (it is positioned out of flow),
  so «Upload» + sr-only «: the policy…» reads «Upload : the policy…». Match such names in e2e with
  a pattern (`/رفع\s?: …/`).
- A form that unmounts after its action (a review decision, an assignment) can't show its own
  success message: assert the outcome (the new status, the history entry) instead.
- `SEED_DEBUG=1 pnpm db:reset` logs every seeded step the services refused.

**Deployment**

- Migrations are backward compatible (expand, then contract; `docs/ops/UPGRADE.md`): during a
  rolling upgrade and after a rollback, the previous release runs on the new schema. Add columns
  nullable or with a default; rename or drop only in a later release; index big tables
  `CONCURRENTLY`; backfill from the worker, not the migration.
- Readiness (`core/health`, `migrationProblem`): a database behind `EXPECTED_MIGRATION` or with a
  failed migration fails it; one ahead of the code passes. Prisma doesn't wrap a migration in a
  transaction, so a failed one may be half-applied, and every pod goes unready on purpose.
- The image installs production dependencies only (`pnpm install --prod`): anything a process
  needs at runtime, including `tsx` and `prisma`, is a `dependency`, not a `devDependency`.
- A new environment variable goes in `.env.example` and in the chart: `config` in `values.yaml`
  if it isn't secret, otherwise the key lists in `templates/_helpers.tpl` (`murshid.env`) and
  `docs/ops/INSTALL.md`.
- The worker writes its heartbeat to `WORKER_HEARTBEAT_FILE` (the chart's liveness probe) as well
  as Redis (`/api/health/ready`'s `workerHeartbeatAgeSeconds`).
- `provision()` (core/setup) is idempotent and checks its inputs before writing; a tenant nobody
  has joined yet gets its SLA defaults and bridge rules in the transaction that adds its first
  member.

## Gotchas

- Better Auth `disabledPaths` blocks only HTTP routes; `auth.api.*` calls bypass it.
- For a SAML provider, Better Auth's `issuer` is Murshid's SP entity ID; the IdP's entity ID
  goes in `idpMetadata.entityID` (`registerTenantSso` handles this; see ADR 0007).
- `auth.verification.id` must stay `text`: Better Auth keys single-use records (SAML assertion
  IDs) by a base64url digest, and a `uuid` column turns replay protection into a 500.
- `getAuthSession()` reads with `disableRefresh` before checking idle/absolute timeouts, then
  refreshes; don't call Better Auth's `getSession` directly.
- `next start` runs with `NODE_ENV=production`, so `config()` rejects the development
  `BETTER_AUTH_SECRET`. Use a random secret in `.env` when running a production build locally.
- Changing `BETTER_AUTH_SECRET` invalidates stored TOTP secrets: re-seed afterwards.
- Sign-in is rate limited (10 per minute per IP). The e2e `signIn` helper waits out the limit
  and retries, so a full run takes a few minutes.
- Stop the production server with `pkill -f next-server` (`pkill -f "next start"` misses it). A
  server left running across `pnpm build` serves 500s.
- `<html>` and `<body>` carry `suppressHydrationWarning`: browser extensions (Grammarly, password
  managers) add attributes to them before React loads, which the dev overlay reports as a hydration
  error. It covers those two elements' attributes only.
- Next.js page files may export only what Next.js expects; shared maps go in `components/*.ts`.
- Props from server to client components must be serializable: pass bound server actions
  (`action.bind(null, id)`) and strings, never functions. Typecheck and build don't catch it;
  the page returns a 500 at runtime.
- Uploads go through server actions; the 20 MB limit is set twice in `next.config.ts`
  (`serverActions.bodySizeLimit`, `proxyClientMaxBodySize`).
- Search indexes (GIN, trigram, HNSW) exist only in migration SQL: list new ones in
  `SQL_ONLY_INDEXES` (`packages/db/src/migrate.ts`), or the drift check reports them.
- The audit trigger names actions `<table>.<operation>` (e.g. `roadmap.update`).
- `sod:override` is held by no system role; tests and demos that need it use a custom role.
- Prisma's pg adapter logs a DeprecationWarning about parallel queries in a transaction
  (`Promise.all` inside `withContext`). It is harmless.
- Postgres trigger `TG_ARGV` is NULL when a trigger has no arguments; `coalesce` it.
- Zod 4: `.prefault({})` for defaulted objects; `z.uuid()`, `z.url()`, `z.iso.date()`;
  `z.partialRecord(z.enum(…), …)` for a record whose keys are optional.
- Prisma: write SQL NULL into a nullable `Json` column with `Prisma.DbNull`, not `null`.
- next-intl reads a dot in a message key as nesting: a key like `"task.assigned"` gives
  MISSING_MESSAGE. Nest the keys instead (`lib/messages.test.ts` checks this).
- Client components must not import values from `@murshid/core`, because it would bundle the
  database client. Put shared constants in `@murshid/shared`. Where a client component keeps a
  copy of an engine constant, `lib/client-constants.test.ts` checks that it still matches.
- The `evidence_guard` trigger has three rules:
  - A stored file (key, SHA-256, size, type, name) can't be swapped, even in a draft.
  - A record's identity can't change.
  - Approved, rejected and expired records are frozen. Only approved → expired may change
    other columns.
- The app role may update only the acknowledgement columns of `escalation`. It can't change
  `assignment_decision` or `evidence_review` at all. The seed back-dates history with
  `withTenant(…, { role: "owner" })`.
- Trigger errors raise `check_violation` with a named constraint (`evidence_decided_immutable`,
  `task_dependency_no_cycle` and others). Test them with
  `isConstraintError(error, "<name>")` (exported by `core/tasks`), not the message text. Start
  the message with the constraint name too (`'name: …'`): Prisma's pg adapter drops the
  `constraint` field, so the message is the only place `isConstraintError` can find it.
- `setAssignee` and other helpers that take a `tx` must run inside the caller's
  `withContext`. Don't open a second transaction for them.
- FullCalendar is pinned to v6 (MIT). `components/tasks/calendar.tsx` patches its markup for axe.
  Re-run the Phase 3 e2e test after any upgrade.
- The demo seed marks its outbox events processed, so the worker doesn't email seeded history.
- Prisma turns `NOT: { col: { lt: x } }` into `NOT (col < x)`, which is NULL, so false, when the
  column is NULL: open records vanish. Write `OR: [{ col: null }, { col: { gte: x } }]`.
- `lib/messages.test.ts` reads `{Word}` and `{word,` in a message as placeholders, so an ICU
  branch that is a single word (`=0 {Today}`) fails the placeholder check. Use two words or more.
- Snapshot KPIs (`SNAPSHOT_KPIS` in `itsm/kpi-calc.ts`) keep their value once their month has
  ended; other KPIs are recomputed, and the current month is measured up to now (ADR 0019).
- In a header or any flex row that must fit a 390 px phone, give the text item `min-w-0` (and
  `truncate`) and the fixed items `shrink-0`. In RTL an overflow to the left makes the page
  scroll sideways, which the e2e side-scroll checks catch.
- In e2e tests, prefer `getByRole("textbox", { name, exact: true })` to `getByLabel`: the change
  form has a risk question and a plan with the same label ("خطة التراجع").
- Inside an SVG, set `style={{ direction: "ltr" }}` and mirror x yourself for RTL: an inherited
  `direction: rtl` flips every `text-anchor` and clips labels. Give text that holds an Arabic date
  its own `direction` attribute, because the date carries direction marks.
- A hyphenated ISO date inside Arabic text reads back to front (2027-01-03 shows as 03-01-2027).
  In Arabic prose, write the date in words (`3 يناير 2027`) or isolate it in a `<bdi>`.
- Under row-level security a query's own conditions narrow an index scan only if their operators
  are leakproof, and PostgreSQL ships enum equality unmarked. `pnpm db:bootstrap` and
  `pnpm restore` mark `enum_eq`/`enum_ne` LEAKPROOF per database (`LEAKPROOF_ENUMS`); a database
  made any other way needs it too, or every `status` filter reads the tenant's whole table.
  Partial indexes don't help Prisma queries: Prisma sends `CAST($1::text AS enum)`, which the
  planner can't match to an index predicate.
- Prisma's `distinct` fetches every row and de-duplicates in Node. On a big table, write SQL
  (`auditFilterOptions` uses a loose index scan). Likewise, load related rows for a list in one
  query per relation, never one per row (`linksOfMany` in `evidence/service.ts`).
- The audit viewer checks the chain from the nightly checkpoint (`app.audit_verify_recent()`,
  `app.audit_checkpoint`, written only by `app.audit_checkpoint_refresh()`). `app.audit_verify()`
  is still the full check (restore, tests).
- Fictional regulatory content stays fictional all the way down: in seeds, tests and demos the
  issuer, title and summary of a circular must all say it is invented.
