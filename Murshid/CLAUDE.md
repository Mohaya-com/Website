# CLAUDE.md: Murshid

Murshid is a self-contained pnpm workspace inside this repository. Run every command from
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
pnpm db:migrate:dev <name>   # new migration from schema.prisma; then add RLS policy + audit trigger by hand
pnpm db:seed | db:reset      # demo data | drop + migrate + seed
pnpm test                    # unit + integration (integration recreates murshid_test)
pnpm test:unit | test:integration
pnpm typecheck
pnpm lint                    # eslint + dependency-cruiser + scripts/check-rtl-classes.mjs
pnpm build && pnpm start:web # needed before pnpm e2e
pnpm e2e                     # Playwright, Arabic + English, axe
pnpm framework:import frameworks/x.yaml [--dry-run] [--tenant <slug>]
pnpm demo:totp               # current TOTP code for seeded admins
```

Local services in this container (Docker Hub may be rate-limited): `pg_ctlcluster 16 main start`
(port 5432) and `redis-server --port 6380 --daemonize yes`; `.env` points at them.

## Folder map

```
apps/web/app/(auth)          sign-in, mfa, mfa/setup, select-tenant
apps/web/app/(app)           dashboard, frameworks, advisor, assessments, maturity (heat map, controls),
                             roadmaps (goals, roadmaps), approvals,
                             admin/{users,groups,roles,sso,frameworks,audit,ai,knowledge}, forbidden
apps/web/app/platform        platform admin: tenants, break-glass
apps/web/app/api             auth/[...all], v1/*, health/{live,ready}
apps/web/lib                 context.ts (pageContext, requirePage, actionContext), action.ts, api.ts (apiRoute), i18n.ts
apps/web/messages            ar.json, en.json (keys must match; see lib/messages.test.ts)
apps/web/components          shell/, auth/, admin/, advisor/, ai/, assessments/, maturity/, roadmaps/, approvals/
apps/worker/src/main.ts      heartbeat, outbox → BullMQ, nightly audit-chain verification
packages/shared/src          permissions.ts (catalogue + SYSTEM_ROLES), rbac.ts (can), sod.ts, approvals.ts (flow logic),
                             text.ts (Arabic normalization), tenant.ts, ids.ts, locale.ts
packages/db/prisma           schema.prisma, migrations/ (SQL with RLS, triggers, functions, search indexes)
packages/db/src              client.ts (db(role)), tenant.ts (withTenant), bootstrap.ts, migrate.ts, testing.ts
packages/ai/src              providers/ (anthropic, openai-compatible, mock), embeddings/, prompts/ (versioned), redaction.ts
packages/core/src/<module>   auth, identity, audit, frameworks, platform, context, sod, jobs, health, telemetry, config,
                             logger, errors; Phase 2: ai (gateway), knowledge, advisor, assessment (maturity engine,
                             wizard, heat map), approvals, planning (goals, roadmaps, quick wins); testing (fixtures);
                             seed (index.ts, phase2.ts + phase2-data.ts for Demo Bank's assessment and roadmaps)
packages/ui/src              tokens (styles.css) and components; client components via subpaths (@murshid/ui/dialog)
frameworks/                  sama-itgf.yaml + stub packs
e2e/                         playwright.config.ts, helpers.ts, phase1.spec.ts, phase2.spec.ts
```

## Conventions

**Tenancy and data access**

- Every tenant query runs inside `withContext(ctx, tx => …)` (core) or `withTenant()` (db),
  which sets the transaction-local settings that RLS and the audit trigger read. Never query
  tenant tables with `db("app")` outside a context: RLS returns nothing.
- Database roles: `db("app")` at runtime; `db("platform")` for global content and tenant
  lifecycle; `db("owner")` only in migrations, the seed and tests.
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

**Testing**

- Unit tests: `*.test.ts` next to the code. Integration tests: `*.int.test.ts`; they run
  serially against `murshid_test`, which is recreated per run. Use `@murshid/db/testing`
  helpers for fixtures.
- e2e tests share seeded data and run in one worker. Select by role and accessible name;
  `form button[type=submit]` also matches the language switcher.
- Phase 1's admin e2e test adds a role to a seeded user, so run `pnpm db:reset` before a full
  `pnpm e2e`. The Phase 2 tests can be rerun on the same data.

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
- Zod 4: `.prefault({})` for defaulted objects; `z.uuid()`, `z.url()`, `z.iso.date()`.
