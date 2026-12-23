# QUPETra (كيوبترا)

Code name and folder: **Murshid**. Users see the product as QUPETra, written «كيوبترا» in the
Arabic interface, with its logo ([ADR 0032](docs/adr/0032-qupetra-name-logo-and-navy-sidebar.md),
[brand](docs/brand/README.md)).

An Arabic-first compliance advisor and IT service management platform for Saudi banks. It
assesses maturity against SAMA frameworks, plans the work, tracks execution, and runs ITSM
processes that produce compliance evidence as a side effect.

**Status:** Phases 1–6 are built and reviewed.

- **Phase 1, foundation:** sign-in with TOTP and per-tenant SSO, tenants and roles with
  row-level security, a tamper-evident audit log, framework packs with the SAMA ITGF structure,
  and the bilingual shell.
- **Phase 2, assess and plan:** a maturity assessment with AI suggestions that an assessor
  confirms, the heat map, the compliance advisor with citations, and approved roadmaps with quick
  wins.
- **Phase 3, execute:**
  - tasks from the roadmap, with board, list, Gantt and calendar views;
  - smart assignment with recorded overrides;
  - reminders and escalations;
  - evidence with a coach, review and immutable storage that raises maturity;
  - notifications by email and in the app, and weekly digests.
- **Phase 4, IT service management:**
  - incidents with business-hours SLA clocks and breach warnings, and major incidents with
    post-incident reports;
  - problems and known errors;
  - changes with a risk questionnaire, security review and a CAB that votes and publishes
    minutes;
  - releases, and patches tracked server by server;
  - a service catalog with approvals and a self-service portal;
  - a CMDB with discovery reconciliation;
  - every record tagged to the ITGF controls it evidences, with monthly KPIs and evidence
    packages.
- **Phase 5, report and differentiate:**
  - a board dashboard: maturity against plan over time, delivery trends, maturity by
    department and owner, and service management;
  - the SAMA-ready compliance report and the board report as Excel or PDF, in Arabic or English,
    with every download audited;
  - an audit trail with filters, record history and export;
  - a template studio that tailors policies and procedures to the bank, versions them and sends
    them for approval (DOCX and PDF);
  - a mock SAMA inspection scored by a fixed rubric, whose gaps become tasks after approval;
  - a what-if simulator and a cross-framework impact map;
  - a regulatory watch that turns an approved circular's impact into tasks.
- **Phase 6, integrate and scale:**
  - one-way imports from ServiceNow and Jira Service Management, with field mapping and a
    sync history;
  - Teams notifications through a Workflows webhook, and task due dates and CAB meetings in
    Outlook through Microsoft Graph;
  - peer benchmarking that a bank opts into, shown only for cohorts of five banks or more;
  - hardening:
    - a nonce-based Content-Security-Policy and rate limits;
    - integration credentials encrypted under a key ring that can be rotated;
    - SCIM user provisioning;
    - a bill of materials;
    - backup and restore with a recorded drill;
    - ASVS and SAMA CSF reviews;
  - load tests at 50,000 tasks and 100,000 ITSM records;
  - a deployment kit: container image, Helm chart, the DBA's bootstrap script, and install,
    upgrade and sizing guides.

  The integrations have been tested only against the local mocks, and the chart has not yet
  been installed on a real cluster.

See [docs/PLAN.md](docs/PLAN.md) for the phases and [docs/DEMO.md](docs/DEMO.md) for the demo
script.

All demo data is fictional ("Demo Bank", "Sample Finance Company").

## Quick start

Requirements: Node 22, pnpm 10, PostgreSQL 16 with pgvector, Redis 7. Docker Compose provides
the last two.

```bash
cp .env.example .env            # works as is for a local trial; beyond that, set a random
                                # BETTER_AUTH_SECRET (openssl rand -base64 32)
docker compose up -d            # Postgres + pgvector (5433), Redis (6380), Mailpit (8025)
pnpm install
pnpm db:bootstrap               # database roles, databases, schemas, pgvector
pnpm db:reset                   # migrate, then seed the demo tenants and framework packs
pnpm dev                        # web on http://localhost:3100 and the worker
```

Sign in as `fahad.alqahtani@demobank.example` (Tenant Admin) with the `SEED_PASSWORD` from
`.env`. [docs/DEMO.md](docs/DEMO.md) lists the other accounts.

First time on this kind of setup? [docs/GETTING-STARTED.ar.md](docs/GETTING-STARTED.ar.md) walks
through every step in Arabic, from installing Docker Desktop and Node.js to signing in, and
[docs/GETTING-STARTED.mac.md](docs/GETTING-STARTED.mac.md) does the same in English for a Mac.

Without Docker, point the `DATABASE_*` URLs and `REDIS_URL` in `.env` at your own PostgreSQL 16
(with the `vector` extension available) and Redis.

## Commands

| Command                                                       | What it does                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                                                    | Web (port 3100) and worker, with reload                                     |
| `pnpm build` / `pnpm start:web` / `pnpm start:worker`         | Production build and processes                                              |
| `pnpm db:bootstrap`                                           | Create roles, databases and schemas (superuser `DATABASE_ADMIN_URL`)        |
| `pnpm db:migrate`                                             | Apply migrations as the owner role                                          |
| `pnpm db:migrate:dev <name>`                                  | Create a migration from `schema.prisma` changes                             |
| `pnpm db:seed` / `pnpm db:reset`                              | Seed demo data / drop, migrate and seed (development only)                  |
| `pnpm framework:import <file…> [--dry-run] [--tenant <slug>]` | Load or preview a framework pack                                            |
| `pnpm demo:totp`                                              | Current TOTP code for the seeded admins (development only)                  |
| `pnpm test`                                                   | Unit and integration tests (integration tests use a separate test database) |
| `pnpm typecheck` / `pnpm lint`                                | TypeScript; ESLint, module boundaries and RTL class check                   |
| `pnpm e2e`                                                    | Playwright tests in Arabic and English with axe (needs a built, seeded app) |
| `pnpm check`                                                  | typecheck + lint + test                                                     |
| `k6 run --no-usage-report load/itsm-smoke.js`                 | k6 smoke run against a running, seeded app (results in `docs/load/`)        |
| `pnpm mock:integrations`                                      | Mock ServiceNow, Jira, Teams and Graph on port 4010 (demo and tests)        |
| `pnpm provision --tenant <slug> …`                            | Create a real tenant and its first admin, without demo data                 |
| `pnpm secrets:rotate`                                         | Re-encrypt integration credentials under the active key                     |
| `pnpm backup` / `pnpm restore` / `pnpm backup:drill`          | Logical backup, checked restore, and the restore drill                      |
| `pnpm sbom`                                                   | CycloneDX bill of materials                                                 |

## Layout

```
apps/web          Next.js 16 app: pages, server actions, /api/v1, /api/auth, /api/health
apps/worker       Outbox relay, BullMQ queues, audit-chain check, per-tenant sweeps, heartbeat
packages/shared   Types, permission matrix, segregation-of-duties rules, tenant settings
packages/db       Prisma schema and migrations (RLS, triggers, functions), withTenant()
packages/core     Domain modules: auth, identity, audit, frameworks, ai, knowledge, advisor,
                  assessment, planning, approvals, tasks, assignment, reminders, evidence,
                  notifications, digest, itsm, reporting, templates, inspection, simulation,
                  regulatory, integrations, benchmarking, secrets, scim, setup, seed
packages/ai       Model providers (Anthropic, OpenAI-compatible, mock), embeddings, prompts
packages/integrations  File storage (filesystem, S3), SMTP, calendar files, reports, Word;
                  ServiceNow, Jira, Teams and Graph clients behind one outbound policy; mocks
packages/ui       Design tokens and RTL-checked components
frameworks/       Framework packs (YAML)
e2e/              Playwright tests
load/             k6 scripts
docker/           Dockerfile (the image for web, worker and the one-off jobs)
deploy/           Helm chart and the DBA's bootstrap SQL
docs/             ARCHITECTURE.md, PLAN.md, DEMO.md, adr/, load/ (load test results),
                  ops/ (install, upgrade, sizing, backup, key rotation), security/ (reviews)
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/)
- [Delivery plan](docs/PLAN.md)
- [Demo script](docs/DEMO.md)
- Operations: [install](docs/ops/INSTALL.md), [upgrade](docs/ops/UPGRADE.md),
  [sizing](docs/ops/SIZING.md), [backup and restore](docs/ops/BACKUP-RESTORE.md),
  [key rotation](docs/ops/KEY-ROTATION.md)
- Security: [ASVS review](docs/security/ASVS-REVIEW.md),
  [SAMA CSF alignment](docs/security/SAMA-CSF-ALIGNMENT.md),
  [dependencies](docs/security/DEPENDENCIES.md)
- [CLAUDE.md](CLAUDE.md): conventions for contributors and coding agents
