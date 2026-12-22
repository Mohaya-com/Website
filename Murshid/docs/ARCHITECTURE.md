# Murshid (مُرشِد): Architecture

> **Status: approved; Phase 1 (foundation) built.** Decisions D1–D6 were approved with their recommended defaults. Where Phase 1 changed the design, this document was updated and the reason recorded in [docs/adr](adr/). The phased build plan is in [PLAN.md](PLAN.md).

Murshid is a multi-tenant SaaS platform for Saudi banks. It combines an AI compliance advisor for SAMA frameworks, maturity assessment and roadmap planning, task execution with smart assignment, evidence management, and an ITSM module whose records turn into compliance evidence automatically.

The product is built around one loop, and every module exists to serve a step in it:

```
diagnose ──▶ plan ──▶ assign ──▶ execute ──▶ evidence ──▶ maturity update ──▶ SAMA report
   ▲                                              ▲                                 │
   │                                  ITSM records (auto-evidence, KPIs)            │
   └────────────────────── regulatory updates, mock inspection ◀───────────────────┘
```

---

## Contents

1. [Where Murshid lives in this repository](#1-where-murshid-lives-in-this-repository)
2. [Technology stack and changes from the brief](#2-technology-stack-and-changes-from-the-brief)
3. [System context and runtime](#3-system-context-and-runtime)
4. [Code layout and module boundaries](#4-code-layout-and-module-boundaries)
5. [Request flow, tenancy and row-level security](#5-request-flow-tenancy-and-row-level-security)
6. [Authentication, RBAC and segregation of duties](#6-authentication-rbac-and-segregation-of-duties)
7. [Data model](#7-data-model)
8. [Pluggable framework packs](#8-pluggable-framework-packs)
9. [Maturity engine](#9-maturity-engine)
10. [AI layer: providers, RAG and citations](#10-ai-layer-providers-rag-and-citations)
11. [Workflow engines: tasks, reminders, escalations, SLA](#11-workflow-engines-tasks-reminders-escalations-sla)
12. [Smart assignment and team health](#12-smart-assignment-and-team-health)
13. [Evidence and the evidence coach](#13-evidence-and-the-evidence-coach)
14. [ITSM and the compliance bridge](#14-itsm-and-the-compliance-bridge)
15. [Notifications and calendar](#15-notifications-and-calendar)
16. [Documents, reports and exports](#16-documents-reports-and-exports)
17. [Front end: Arabic-first RTL design system](#17-front-end-arabic-first-rtl-design-system)
18. [Security, privacy and regulatory alignment](#18-security-privacy-and-regulatory-alignment)
19. [Performance](#19-performance)
20. [Observability](#20-observability)
21. [Testing strategy](#21-testing-strategy)
22. [Deployment](#22-deployment)
23. [Decision log](#23-decision-log)

---

## 1. Where Murshid lives in this repository

This repository already holds two unrelated products: the Compound Visitor Management System at the root (`apps/`, `packages/`) and Meyar in `Gold/`, which is a self-contained pnpm workspace. Murshid follows the `Gold/` pattern.

**[Decision]** Murshid is built in its own top-level folder, `Murshid/`, with its own `package.json`, pnpm workspace, lockfile, Docker Compose file, `.env.example`, `README.md` and `CLAUDE.md`. It shares no code or database with the other two products, and nothing outside `Murshid/` changes. If you would rather have Murshid in its own repository, the folder can move as-is.

Local development ports are chosen so they don't clash with the other products (which use 3000, 5173, 5432 and 8787):

| Service | Port |
|---|---|
| Web app (Next.js) | 3100 |
| PostgreSQL 16 + pgvector | 5433 |
| Redis 7 | 6380 |
| MinIO (S3 API / console) | 9000 / 9001 |
| Mailpit (dev SMTP capture / web UI) | 1025 / 8025 |

---

## 2. Technology stack and changes from the brief

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript (strict, `noUncheckedIndexedAccess`) | One language across web, worker and domain code. |
| Front end | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui (Radix), next-intl | Same major versions as the other products in this repo. Arabic is the default locale; English is second. |
| HTTP layer | Next.js route handlers (`/api/v1/*`) and server actions | Thin adapters over framework-free domain modules (see below). |
| Background work | Separate Node worker process: Redis 7 + BullMQ | Reminders, escalations, SLA timers, ingestion, AI jobs, digests, reports, integrations. |
| Database | PostgreSQL 16 + pgvector, Prisma ORM 7 | Row-level security for tenant isolation. |
| Auth | **Better Auth** (instead of Auth.js) | See change 1 below. |
| AI | `LLMProvider` and `EmbeddingProvider` interfaces | Default LLM: Anthropic Claude API, model `claude-opus-5-5`. Also an adapter for self-hosted models and a deterministic mock. |
| Files | S3-compatible object storage (MinIO locally) | Server-side encryption, presigned URLs, SHA-256 on every evidence file. |
| Documents | `docx` (DOCX), headless Chromium via Playwright (PDF), ExcelJS (XLSX) | Chromium renders Arabic shaping and RTL correctly in PDFs. |
| Validation | Zod 4 | One schema per input, shared by UI, API and worker. |
| Tests | Vitest (unit, integration), Playwright (end-to-end), axe-core (accessibility) | |
| Code quality | ESLint (flat config) + typescript-eslint, Prettier, dependency-cruiser | dependency-cruiser enforces module boundaries in CI. |
| Observability | pino (structured JSON logs), OpenTelemetry (traces/metrics, optional OTLP export), health endpoints | |

### Backend choice: Next.js route handlers, not NestJS

**[Decision]** The backend is a modular monolith whose domain logic lives in plain TypeScript packages. Next.js route handlers and server actions call those packages directly, and a separate worker process runs the same packages for background jobs. I am not proposing a separate NestJS service, for these reasons:

- **One deployable, two entrypoints.** The same image runs as `web` or `worker`. Banks deploying on-prem operate fewer services, and there is no internal HTTP hop between UI and API.
- **Server components read domain services directly.** Dashboards don't serialize through an internal REST layer, which helps the 2-second target.
- **NestJS mainly adds dependency injection and decorators.** The parts we need from it are available with less ceremony: Zod schemas generate the OpenAPI document for `/api/v1`, and module boundaries are enforced by dependency-cruiser rather than by a DI container.
- **There is an escape hatch.** Domain modules don't import Next.js. If a bank later requires a separate API tier, the same modules can be mounted in a standalone Fastify or NestJS server without rewriting business logic.

### Change 1: Better Auth instead of Auth.js

**[Decision]** The brief asks for Auth.js. I recommend Better Auth instead, for two reasons:

1. **Maintenance.** Auth.js is now maintained by the Better Auth team. Existing Auth.js users still get security patches, but the maintainers recommend Better Auth for new projects ([announcement](https://better-auth.com/blog/authjs-joins-better-auth), [discussion](https://github.com/nextauthjs/next-auth/discussions/13252)). Auth.js v5 is also still labelled beta.
2. **SAML.** Auth.js has no native SAML support; banks with on-prem AD FS need it. Better Auth's SSO plugin supports OIDC and SAML 2.0, with identity providers registered per tenant at runtime, SP- and IdP-initiated sign-in and single logout ([docs](https://www.better-auth.com/docs/plugins/sso)). It also has TOTP two-factor authentication and database sessions that can be revoked.

Fallback if Better Auth's SAML support proves insufficient against a bank's IdP: put an open-source broker (Keycloak) in front and connect it as a single OIDC provider. The rest of the design doesn't change.

### Change 2: Prisma is kept, with pgvector through raw SQL

Prisma ORM 7 has no native `vector` type; vector columns appear as `Unsupported("vector")` ([Prisma docs](https://www.prisma.io/docs/postgres/database/postgres-extensions)). I'm keeping Prisma as you asked. Vector writes and similarity queries are isolated in one repository file in the `knowledge` module and use TypedSQL or `$queryRaw`. Row-level security policies, triggers and indexes that Prisma cannot express are hand-written SQL inside Prisma migration files. pgvector is not a trusted extension, so `pnpm db:bootstrap` creates it with the superuser connection; migrations run as `murshid_owner` and never need superuser rights.

### Change 3: Embeddings get their own provider interface

Anthropic does not offer an embedding model, so embeddings are a separate interface with these implementations:

| Provider | Cost | Data residency | Notes |
|---|---|---|---|
| Self-hosted multilingual model (for example BGE-M3 or multilingual-e5-large, served by Hugging Face TEI or Ollama) | Free | Stays in the deployment | Both handle Arabic. This is the recommended production default. |
| Voyage AI | **Paid** | Leaves KSA | Only with your approval. |
| Deterministic hash embedder | Free | Local | Tests and CI only. |

Retrieval is hybrid (vector plus Arabic/English full-text search; see section 10), so the knowledge engine still works with keyword search alone when no embedding server is configured.

---

## 3. System context and runtime

### System context

```
                    Bank staff · consultants · auditors (browser, desktop + mobile)
                                          │ HTTPS
                                          ▼
 ┌────────────────────────────────────────────────────────────────────────────┐
 │                                  Murshid                                   │
 │                                                                            │
 │   web (Next.js: UI + /api/v1 + auth)        worker (BullMQ processors)      │
 │            │                                       │                       │
 │            └──────────────┬────────────────────────┘                       │
 │                           ▼                                                │
 │   PostgreSQL 16 + pgvector (RLS)    Redis 7 (queues, pub/sub, rate limits)  │
 │   S3-compatible storage (evidence, templates, exports)                     │
 └───────┬──────────────┬───────────────┬───────────────┬─────────────────────┘
         │              │               │               │
         ▼              ▼               ▼               ▼
  Identity provider  SMTP relay   Microsoft 365     LLM endpoint            Existing ITSM
  (Entra ID: OIDC;               (Teams, Outlook   (Claude API, or a        (ServiceNow,
   AD FS: SAML)                   via Graph;        self-hosted model)       Jira SM; import)
                                  stubs in MVP)    Embedding server
```

### Runtime processes

| Process | What it does | Scaling |
|---|---|---|
| `web` | Renders the UI, serves `/api/v1/*` and `/api/auth/*`, validates and authorizes every request, writes business data and outbox events in one transaction, and streams live updates to browsers over Server-Sent Events. | Stateless; scale horizontally. |
| `worker` | Consumes BullMQ queues and runs the scheduled sweepers: outbox relay, reminders, escalations, SLA, KPI computation, ingestion, AI jobs, digests, report rendering, ITSM sync. | Scale by queue; each queue has its own concurrency. |
| `migrate` | One-off release job: `prisma migrate deploy` as the database owner role. | Runs once per release. |

Background work is reliable because of a **transactional outbox**. A service writes its business change, its audit row and an `OutboxEvent` in the same database transaction. The worker relays outbox events to BullMQ queues and marks them processed, so an event is never lost when Redis is briefly down, and never published for a transaction that rolled back.

---

## 4. Code layout and module boundaries

```
Murshid/
├── apps/
│   ├── web/                  Next.js app
│   │   ├── app/(auth)/…               sign-in, MFA, tenant selection
│   │   ├── app/(app)/…                the signed-in application (routes below)
│   │   ├── app/platform/…             platform administration (tenants, break-glass)
│   │   ├── app/portal/…               ITSM self-service portal (Phase 4)
│   │   ├── messages/{ar,en}.json      UI text
│   │   ├── app/api/v1/…               versioned REST API (OpenAPI from Zod)
│   │   ├── app/api/auth/…             Better Auth handler
│   │   └── app/api/health/…           liveness and readiness
│   └── worker/               BullMQ processors and schedulers
├── packages/
│   ├── shared/               Zod schemas, types, permission matrix, state machines,
│   │                         i18n messages (ar, en), date/Hijri/number utilities
│   ├── db/                   Prisma schema, migrations (incl. RLS, pgvector, triggers),
│   │                         tenant-scoped client (withTenant), bootstrap and migrate scripts
│   ├── core/                 Domain modules, one folder each (table below)
│   ├── ai/                   LLM and embedding providers, RAG pipeline, prompts,
│   │                         output schemas, evaluation set
│   ├── integrations/         Email, Teams, Outlook, object storage, ITSM adapters,
│   │                         DOCX/PDF/XLSX renderers
│   └── ui/                   Design tokens, shadcn components checked in RTL, charts,
│                             Kanban, Gantt, calendar, layouts
├── frameworks/               Framework packs (YAML): sama-itgf.yaml + empty stubs
├── docker/                   Dockerfile, Postgres init SQL
├── e2e/                      Playwright tests (Arabic and English)
├── docs/                     ARCHITECTURE.md, PLAN.md, DEMO.md, adr/
├── docker-compose.yml
├── CLAUDE.md
└── .env.example
```

Main application routes (the language is not part of the URL: it comes from the `NEXT_LOCALE` cookie, set from the user's saved preference at sign-in and by the language switcher; Arabic is the default, see [ADR 0003](adr/0003-locale-in-cookie.md)): `dashboard`, `frameworks`, `assessments`, `advisor`, `roadmaps`, `tasks` (board, list, Gantt and calendar views), `evidence`, `itsm/{incidents,problems,changes,cab,requests,catalog,cmdb,sla,kb,releases,patches}`, `reports`, `templates`, `inspection`, `regulatory`, `admin/{users,groups,roles,sso,frameworks,sources,settings,audit}`.

### Domain modules (`packages/core`)

| Module | Owns | Phase |
|---|---|---|
| `identity` | Tenants, memberships, roles and scoped role assignments, groups, departments, skill profiles, SSO configuration, segregation-of-duties policy | 1 |
| `audit` | Audit log writer, hash chain, viewer queries | 1 |
| `frameworks` | Frameworks, domains, controls, requirements, cross-framework mappings, maturity models, pack importer | 1 |
| `approvals` | Generic approval flows reused by roadmaps, AI plans, documents, regulatory impacts, service requests and changes | 2 |
| `knowledge` | Reference sources, documents, chunks, ingestion, hybrid retrieval, licence enforcement | 2 |
| `assessment` | Assessments, control assessments, live control status, maturity engine, snapshots, heat map queries | 2 |
| `advisor` | Advisor conversations, roadmap and quick-win generation, best-practice guidance; later the what-if simulator, cross-impact map and mock inspection | 2, 5 |
| `planning` | Goals, roadmaps, phases, milestones, roadmap items, quick wins, conversion of an approved roadmap into tasks | 2, 3 |
| `tasks` | Tasks, dependencies, comments, RACI, reminders, escalation rules, assignment engine, team health | 3 |
| `evidence` | Evidence, reviews, auditor testing, evidence coach, expiry | 3 |
| `notifications` | In-app notifications, channels, preferences, digests | 3 |
| `itsm` | Incidents, problems, known errors, changes, CAB, releases, patches, catalog, requests, CMDB, SLA engine, business calendars, knowledge articles | 4 |
| `bridge` | Compliance bridge rules, control tagging of ITSM records, KPI definitions and measurements, evidence packages | 4 |
| `templates` | Template library, generated documents and their versions | 5 |
| `reporting` | Dashboard read models, SAMA report and board report exports | 5 |
| `regwatch` | Regulatory updates and their proposed impacts | 5 |
| `benchmarking` | Opt-in anonymized cohort aggregates ([ADR 0026](adr/0026-peer-benchmarking.md)) | 6 |
| `sync` | Connections to external ITSM tools, external record references, sync runs | 6 |
| `onboarding` | The setup wizard: chosen frameworks and versions, domain responsibilities, the derived document checklist, exemptions, upload classification, tasks for gaps, rule-based recommendations ([ADR 0031](adr/0031-setup-wizard.md)) | after 6 |

Boundary rules, enforced by dependency-cruiser in CI:

- A module exposes its services and types through its `index.ts` only. Other modules never import its internals or query its tables.
- Side effects across modules go through domain events in the outbox (for example `evidence.approved` → `assessment` recomputes the control's maturity → `notifications` informs the control owner).
- `core` doesn't import Next.js, BullMQ or provider SDKs. It talks to `ai` and `integrations` through interfaces.

---

## 5. Request flow, tenancy and row-level security

### Request flow

```
request ─▶ Better Auth session ─▶ RequestContext { tenantId, membershipId, userId, roles, locale, requestId }
        ─▶ Zod parse ─▶ can(ctx, permission, resource) ─▶ service(ctx, input)
        ─▶ db.withTenant(ctx, tx => { business write + audit + outbox })  ─▶ response
```

`withTenant` opens one transaction and runs `set_config('app.tenant_id', …, true)`, `app.user_id` and `app.request_id` first. The `true` flag makes the settings local to the transaction, so they are safe with a connection pooler in transaction mode. Worker jobs carry `tenantId` and re-establish the same context before touching data.

### Tenancy model

- **One tenant = one bank.** Every tenant-owned table has `tenant_id uuid NOT NULL`, and composite indexes start with `tenant_id`.
- **Global reference content** (framework packs, curated reference sources and templates published by the platform) has `tenant_id IS NULL` and is readable by every tenant. Only the platform role can write it. A tenant can copy global content and adapt its own copy.
- **External consultants** have one user account with memberships in several tenants. They switch tenant in the UI; each switch re-checks membership and starts a new tenant context. A consultant's cross-tenant portfolio view queries each tenant separately under that tenant's own context; it never bypasses row-level security.
- **Platform administrators manage tenants but cannot see tenant data by default.** Access requires a time-limited break-glass grant with a stated reason. The grant is audited and visible to the tenant's admin.

### Row-level security in PostgreSQL

| Database role | Used by | Rights |
|---|---|---|
| `murshid_owner` | migrations | Owns all tables. Never used by the running app. |
| `murshid_app` | web and worker | DML only, `NOBYPASSRLS`. |
| `murshid_platform` | platform operations | Writes global content. Reads across tenants only through `SECURITY DEFINER` functions that return anonymized aggregates (benchmarking) or tenant metadata. |

Every tenant table gets:

```sql
ALTER TABLE app.task ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.task FOR ALL TO murshid_app
  USING      (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
```

RLS is enabled but not `FORCE`d: the policies bind `murshid_app` and `murshid_platform`, which are not table owners, and the owner role is used only by migrations, the seed and the framework CLI. `FORCE` would add nothing for the runtime roles and would block owner-run maintenance ([ADR 0002](adr/0002-rls-database-roles.md)).

Tables that also hold global rows use `USING (tenant_id IS NULL OR tenant_id = …)` for reads and the strict check for writes. Isolation fails closed: without a tenant context, `current_setting(…, true)` is null and every query returns zero rows.

Three automated checks protect this:

1. **Catalogue test:** fails if any table with a `tenant_id` column lacks RLS, a policy, or its audit trigger.
2. **Isolation suite:** seeds two tenants and calls every list and detail service as tenant A, asserting that nothing from tenant B appears.
3. **Raw SQL test:** as `murshid_app` with no tenant context, every tenant table returns zero rows.

Isolation goes beyond the database:

- Object keys are prefixed `tenants/{tenantId}/…`, and files are only reachable through short-lived presigned URLs issued after an authorization check.
- Redis keys and job payloads include the tenant ID.
- Knowledge chunks carry `tenant_id` (null for global sources), so vector search is filtered by the same policies.

Better Auth's own tables (users, sessions, accounts, SSO providers, two-factor secrets) sit in a separate `auth` schema, because sign-in happens before a tenant is known. Only the `identity` module reads them, and it only returns users who share a membership with the current tenant.

---

## 6. Authentication, RBAC and segregation of duties

### Authentication

- **Credentials** (email and password) for development and small tenants, with TOTP two-factor authentication required for privileged roles.
- **SSO per tenant:** OIDC (Microsoft Entra ID) and SAML 2.0 (AD FS and other IdPs). Each tenant registers its IdP and email domains.
  - Users are provisioned just in time on first sign-in. IdP group claims (for example Entra group object IDs) map to Murshid roles.
  - SCIM 2.0 provisioning of users (not groups) was added in Phase 6, at `/api/scim/v2`.
- **Sessions** are stored in the database and can be revoked, using `HttpOnly`, `Secure`, `SameSite=Lax` cookies. The idle timeout (30 minutes by default) and absolute lifetime (12 hours) are platform settings; a tenant can only shorten the idle timeout.
- **Just-in-time provisioning:** an SSO sign-in creates the membership in the tenant that owns the identity provider (`app.sso_provider_tenant()`), checks the email domain, and syncs roles from group claims. Role assignments record their `source` (`manual` or `sso`), so removing a user from an IdP group removes only the roles that group gave them ([ADR 0005](adr/0005-sso-jit-role-source.md)). Linking an SSO identity to an existing password account is disabled.
- **Protections:** account lockout and rate limiting on sign-in (Redis). Step-up re-authentication for sensitive actions (approving a roadmap, exporting the audit log) arrives with the first approval flows in Phase 2; in Phase 1, role changes require a written reason that is stored in the audit log.

### Permissions and scoped roles

A permission is a `resource:action` string, for example `task:assign`, `evidence:approve`, `assessment:confirm`, `roadmap:approve`, `itsm.change:approve`, `audit:read` or `report:export`. A role is a named bundle of permissions. System roles are seeded, and tenant admins can create custom roles.

A **role assignment can be scoped**: tenant-wide, or limited to a framework, domain, department or group. For example, a CISO can be Domain Owner for ITGF domain 3.3 only, or a user can be a CAB Member of one CAB group only. `can(ctx, permission, resource)` checks the scope against the resource's attributes. The permission matrix lives in `packages/shared` and has its own unit tests.

| Role | Main permissions |
|---|---|
| Platform Admin | Tenants, global framework packs and sources, platform settings. No tenant data without break-glass. |
| Tenant Admin | Users, groups, roles, SSO, tenant settings, AI provider choice, retention. |
| CRO / Chief Compliance Officer | Read everything in the tenant; approve roadmaps and regulatory impacts; export SAMA and board reports. |
| CIO | Approve roadmaps and AI plans; executive dashboards; reallocate work. |
| Transformation Office / PMO | Manage roadmaps and tasks; escalation target; override assignments, with a logged reason. |
| Domain Owner (CISO, CDO, BCM manager…) | Own the controls in their scope; assign within scope; approve evidence within scope. |
| Control Owner | Maintain control status; create tasks for their controls; submit evidence. |
| Task Executor | Work on assigned tasks; upload evidence; comment. |
| Reviewer | Approve or reject evidence and task completion. |
| Internal Auditor | Read-only across the tenant, plus evidence testing (sample, test, record results). |
| External Consultant | Memberships in several tenants; assess, advise, draft roadmaps; approval rights only if granted per tenant. |
| Service Desk Agent | Incidents and service requests. |
| Change Manager | Run the change process and schedule CAB meetings. |
| CAB Member | Vote on changes in their CAB. |
| Problem Manager | Problems, root-cause analysis, known errors. |

### Segregation of duties

A segregation-of-duties policy engine runs inside the services; it is not just a UI check. Default rules, configurable per tenant:

| Rule | Enforcement |
|---|---|
| Task owner ≠ task reviewer | Service check plus `CHECK (owner_id <> reviewer_id)` in the database |
| A control's owner may not review evidence for the same control | Service check |
| Evidence submitter ≠ evidence approver | Service check |
| Change requester ≠ change approver; implementer ≠ post-implementation reviewer | Service check |
| An assessor may not confirm the maturity level of a control they own | Service check (can be relaxed per tenant) |

Some rules allow an override, but only with the `sod:override` permission and a written reason, and the override is audited. Others can't be overridden at all.

---

## 7. Data model

The full model is described here so it can be reviewed now. In the build, each phase migrates the tables it uses (see PLAN.md), so the schema never runs ahead of tested code.

### Conventions

- **IDs:** UUIDv7, generated in the application. They are time-ordered, so indexes stay compact.
- **Common columns:** `tenant_id`, `created_at` and `updated_at` (`timestamptz`), `created_by`. Editable records have a `version` column for optimistic locking.
- **Bilingual content** (framework titles, templates, catalog items) is stored as `jsonb` in the form `{ "ar": "…", "en": "…" }` and validated by a shared `LocalizedText` schema.
- **Human-readable ITSM numbers** (`INC-000123`, `CHG-000045`) come from per-tenant sequences.
- **No hard deletes** of anything under audit: records are archived (`archived_at`) or cancelled.
- **Status fields** are Postgres enums, and their transitions are defined as shared state machines.

### Overview

```
Tenant ─┬─ TenantMembership ─┬─ RoleAssignment ── Role
        │      (User)        ├─ GroupMember ── Group
        │                    └─ UserProfile (skills, certifications, capacity)
        ├─ Department (tree)
        │
Framework ─ Domain ─ Control ─ ControlRequirement          MaturityModel ─ MaturityLevel ─ MaturityCriterion
    │                  │  └── ControlMapping (control ↔ control, across frameworks)
    │                  │
    │                  ├── ControlStatus (per tenant: assessed level, evidence level, target, owner)
    │                  ├── ControlAssessment ── Assessment
    │                  ├── RoadmapItem ── Milestone ── RoadmapPhase ── Roadmap ── Goal
    │                  ├── Task ── TaskDependency · TaskComment · RaciEntry · Reminder · Escalation
    │                  ├── Evidence ── EvidenceReview · EvidenceTest
    │                  ├── KpiDefinition ── KpiMeasurement
    │                  └── ItsmControlTag ── (Incident | Problem | ChangeRequest | PatchRecord | ConfigurationItem | …)
    │
ReferenceSource ─ SourceDocument ─ KnowledgeChunk (vector, tsvector, control tags)

Cross-cutting: Approval* · AiInteraction · Notification · OutboxEvent · AuditLog
```

### Identity and organization

| Entity | Key fields | Notes |
|---|---|---|
| `Tenant` | slug, name (ar/en), status, settings (locale, time zone, workweek, AI provider, PII redaction, retention, idle timeout) | One bank. |
| `User` | email, name, preferred locale | Global identity in the `auth` schema; one user can belong to several tenants. |
| `TenantMembership` | tenant, user, department, manager, job title, status, employee number | Everything tenant-specific about a person hangs off the membership. |
| `Role` | tenant (null = system role), key, name (ar/en), permissions[] | |
| `RoleAssignment` | membership, role, scope type (tenant, framework, domain, department, group), scope ID | Scoped roles. |
| `Department` | tenant, name, parent | Tree. |
| `Group` | tenant, name, kind (team, assignment group, CAB, PMO) | |
| `GroupMember` | group, membership, role in group (lead, member) | |
| `Skill` | tenant (null = global catalogue), key, name, category | |
| `UserProfile` | membership, skills (skill, level 1–5), certifications (code such as CISA, CDMP, CISSP, ITIL; issued and expiry dates), weekly capacity hours, availability (leave periods) | Feeds the assignment engine. |
| `PerformanceStat` | membership, period, tasks completed, completed on time, average lateness, rework count | Derived nightly; feeds on-time rate. |
| `TenantSsoConfig` | tenant, protocol (OIDC/SAML), IdP metadata, email domains, group-to-role mapping, JIT default role | |
| `BreakGlassGrant` | platform user, tenant, reason, start, expiry, approved by | |

### Frameworks and maturity

| Entity | Key fields | Notes |
|---|---|---|
| `Framework` | tenant (null = global), code (`SAMA-ITGF`), name, issuer, version, effective date, status (draft, published, retired), supersedes, pack hash | A new version of a framework is a new row linked by `supersedes`. |
| `Domain` | framework, code (`3.3`), title, order | |
| `Control` | domain, code (`3.3.8`), title, principle, objective, order, parent (for nested sub-controls) | The brief's "Subdomain/Control". |
| `ControlRequirement` | control, code, text, type (policy, process, technical, reporting), evidence hints | |
| `ControlMapping` | from control, to control or requirement, relation (equivalent, partial, related), strength 0–1, origin (pack, curated, AI-suggested and approved) | Drives the cross-impact map. |
| `MaturityModel` | framework, name | |
| `MaturityLevel` | model, level 0–5, name, description | |
| `MaturityCriterion` | level, control (null = applies to every control), code, text, accepted evidence types | ITGF Level 3 criteria are seeded as generic criteria; a control can add or override criteria. |

### Knowledge engine

| Entity | Key fields | Notes |
|---|---|---|
| `ReferenceSource` | tenant (null = global), code (`COBIT-2019`, `ITIL-4`, `DAMA-DMBOK`, `NCA-ECC`…), title, publisher, licence status, framework tags | Licence status is one of `public` (shown verbatim), `licensed` (shown verbatim to tenants covered by the licence), `summary_only` (internal summaries only, never verbatim) or `internal`. |
| `SourceDocument` | source, file key, MIME type, language, SHA-256, ingestion status, page count | |
| `KnowledgeChunk` | document, section path (for example `3.3.8 › Control requirements`), heading, content, content kind (`verbatim` or `summary`), language, page range, framework, domain and control tags, token count, `embedding vector(1024)`, `tsv tsvector` | HNSW index on `embedding`; GIN indexes on `tsv` and trigram. The dimension is set per deployment and re-embedded if the model changes. |

### Assessment and planning

| Entity | Key fields | Notes |
|---|---|---|
| `Assessment` | framework, title, scope (domains, departments), period, lead assessor, status (draft, in progress, in review, completed) | |
| `AssessmentAnswer` | assessment, control, question, answer, answered by | Captures the diagnostic wizard's question-and-answer history. |
| `ControlAssessment` | assessment, control, AI-suggested level, AI rationale, AI interaction, current level, target level, rationale, gaps[], evidence links, assessor, confirmed by, confirmed at | Point-in-time result. |
| `CriterionResult` | control assessment or control status, criterion, result (met, partial, not met), evidence IDs | |
| `ControlStatus` | tenant, control, assessed level, evidence-backed level, target level, owner, department, last change, last changed by | Live state of each control for each tenant. |
| `MaturitySnapshot` | tenant, scope (control, domain, framework, department, person), scope ID, level, target, source (assessment, evidence, simulation), taken at | Planned-versus-actual trends. |
| `Goal` | tenant, framework(s), statement, target level, deadline | For example "Level 3 in all ITGF controls in 12 months". |
| `Roadmap` | goal, version, status (draft, proposed, approved, active, superseded), AI interaction, approved by and at | |
| `RoadmapPhase` | roadmap, order, name, start, end, gate criteria | |
| `Milestone` | phase, title, due date, target levels per control | |
| `RoadmapItem` | milestone, title, controls, target level, effort estimate, dependencies, required evidence, frameworks affected | Becomes one or more tasks when the roadmap is approved. |
| `QuickWin` | roadmap or tenant, title, impact score, effort score, ranking (impact ÷ effort), controls, frameworks affected | |

### Approvals (generic)

| Entity | Key fields | Notes |
|---|---|---|
| `ApprovalFlow` | tenant, subject type (roadmap, AI plan, document version, regulatory impact, service request, change), ordered steps (role or permission, any-of or all-of) | Configurable per tenant. |
| `ApprovalRequest` | flow, subject type and ID, requested by, status | |
| `ApprovalDecision` | request, step, approver, decision, reason, decided at | Segregation-of-duties rules apply. |

### Tasks

| Entity | Key fields | Notes |
|---|---|---|
| `Task` | title, description, control, target level, roadmap item, milestone, owner, reviewer, group, status (backlog, to do, in progress, blocked, in review, done, cancelled), priority, start, due, estimate (hours), required evidence[], completed at | `CHECK (owner_id <> reviewer_id)`. Can't move to done until all required evidence is approved. |
| `TaskDependency` | task, depends on, type (finish-to-start) | Cycles are rejected on write. |
| `TaskComment` | task, author, body, mentions | |
| `RaciEntry` | task, membership, R/A/C/I | |
| `AssignmentDecision` | task, ranked candidates with score breakdown, chosen, overridden (yes/no), reason, decided by | Every recommendation and override is kept. |
| `ReminderPolicy` | tenant, scope, offsets in days (default 7, 3 and 1, plus due day), channels | |
| `Reminder` | task, offset, channel, scheduled for, sent at | Generated from the policy and rescheduled when the due date moves. |
| `EscalationRule` | tenant, scope (priority, framework), steps: days overdue → recipients (owner, manager, group, role) | Default: +1 day owner and reviewer, +3 manager, +7 PMO. |
| `Escalation` | task, step, triggered at, notified, acknowledged at | |

### Evidence

| Entity | Key fields | Notes |
|---|---|---|
| `Evidence` | title, kind (file, system record, link, ITSM package), file key, SHA-256, MIME type, size, external reference, period covered, valid until (review cycle), status (draft, submitted, approved, rejected, expired), submitted by, coach report, AI interaction, document type (policy, procedure… for the setup checklist) | Files are immutable; a new version is a new object. |
| `DomainResponsibility` | framework code, domain code, team, owner | Set in the setup wizard; keyed by code so it survives a new pack version. |
| `DocumentExemption` | framework code, control code, document type, reason, decided by | «Does not apply», with the reason inspectors read; keyed by code like the responsibilities. |
| `EvidenceControl` | evidence, control, criterion | One piece of evidence can support several controls in several frameworks. |
| `EvidenceTask` | evidence, task, required-evidence item | |
| `EvidenceReview` | evidence, reviewer, decision, reason, decided at | |
| `EvidenceTest` | evidence, auditor, sample description, result, notes | Internal audit testing. |

### Documents and templates

| Entity | Key fields |
|---|---|
| `Template` | tenant (null = global library), kind (policy, procedure, RACI, committee charter, KPI sheet), title, languages, structured body with placeholders, linked controls |
| `TemplateVersion` | template, version, body, change note |
| `GeneratedDocument` | template, title, status (draft, in review, approved, published), current version |
| `DocumentVersion` | document, version, content, rendered DOCX and PDF keys, AI interaction, created by, approved by |

### KPIs, regulatory watch and AI records

| Entity | Key fields | Notes |
|---|---|---|
| `KpiDefinition` | tenant (null = global), code, name, unit, direction, target, thresholds, frequency, controls, calculator key (automatic) or manual | Automatic KPIs are computed by calculators registered in the `bridge` module. |
| `KpiMeasurement` | KPI, period start and end, value, numerator, denominator, source (auto, manual), computed at, evidence | |
| `RegulatoryUpdate` | tenant (null = global), issuer, reference number, title, issued and effective dates, summary, document, status | |
| `RegulatoryImpact` | update, control, impact type (new, changed, retired), proposed tasks, decision | |
| `AiInteraction` | tenant, user, feature, provider, model, prompt ID and version, input hash, retrieved chunk IDs, output, citations, grounding (`knowledge_base` or `general`), input and output tokens, latency, outcome, human decision | One row per AI call, for audit and cost tracking. |
| `AdvisorConversation`, `AdvisorMessage` | tenant, user, framework context; role, content, citations | |

### ITSM

| Entity | Key fields |
|---|---|
| `Incident` | number, title, description, category, subcategory, impact, urgency, priority (from the matrix), status (new, assigned, in progress, on hold, resolved, closed, cancelled), major flag, assignment group, assignee, caller, affected service and CIs, problem, opened/responded/resolved/closed timestamps, resolution code and notes, post-incident report |
| `PriorityMatrix` | tenant, impact × urgency → priority (default 3 × 3 → P1–P4) |
| `Problem` | number, title, status, root cause, RCA method (5 whys, fishbone), workaround, linked incidents |
| `KnownError` | problem, symptoms, workaround, status, published knowledge article |
| `ChangeRequest` | number, type (standard, normal, emergency), category, justification, impact assessment, risk questionnaire and score, risk level, implementation, test and rollback plans, security review (required, status, reviewer), planned and actual windows, status (draft → submitted → assessment → CAB review → approved → scheduled → implementing → review → closed; or rejected, failed, rolled back), requester, change manager, implementer, affected CIs, CAB meeting, post-implementation review outcome |
| `StandardChangeTemplate` | name, pre-approved plan, risk level, allowed CIs |
| `ChangeApproval` | change, approver, role, decision, reason |
| `CabMeeting` | CAB group, scheduled at, agenda (changes), attendees, decisions, minutes document |
| `FreezeWindow` | tenant, start, end, scope (CI classes, services), reason |
| `Release` | name, version, planned date, changes, status |
| `PatchRecord` | advisory or CVE reference, vendor, severity, released at, target date (from the severity policy), status, exception (approved by, reason, expiry) |
| `PatchDeployment` | patch, CI, status, deployed at |
| `PatchSeverityPolicy` | tenant, severity → target days |
| `ServiceCatalogItem` | name (ar/en), description, category, form schema (JSON), approval flow, fulfilment group, SLA policy, visibility |
| `ServiceRequest` | number, item, requester, answers, status, approvals, fulfilment tasks |
| `ConfigurationItem` | class (service, application, server, database, network device…), name, environment, criticality, owner, support group, attributes, status, source system, last reconciled at |
| `CiRelationship` | from CI, to CI, type (depends on, runs on, connects to, part of) |
| `CmdbReconciliation` | run at, source, matched, drifted, missing, report |
| `SlaPolicy` | name, record type, conditions (priority, service), response target, resolution target, business calendar, statuses that pause the clock |
| `SlaTimer` | record type and ID, policy, kind (response, resolution), started at, paused duration, breach at, stopped at, breached, at risk |
| `BusinessCalendar` | tenant, time zone (default `Asia/Riyadh`), workweek (default Sunday–Thursday), working hours, holidays |
| `KnowledgeArticle` | title, body, language, status, linked incidents and problems, review date |
| `ItsmControlTag` | record type and ID, control, origin (bridge rule, manual) |

### Compliance bridge, integrations and cross-cutting

| Entity | Key fields |
|---|---|
| `BridgeRule` | tenant (null = global default), record type, filter, control codes, KPI codes, evidence package spec (period, contents) |
| `EvidencePackage` | control, period, rule, manifest (record IDs, counts, file hashes), rendered PDF/XLSX keys, linked evidence |
| `IntegrationConnection` | tenant, kind (ServiceNow, Jira SM, SMTP, Teams, Graph), config, encrypted secrets, status |
| `ExternalRecordRef` | connection, external ID, local record type and ID, last synced at, hash |
| `SyncRun` | connection, started and finished at, counts, errors |
| `Notification` | recipient, type, payload, channel, sent at, read at |
| `NotificationPreference` | membership, type, channels, digest mode, quiet hours |
| `OutboxEvent` | tenant, type, payload, created at, processed at, attempts, last error |
| `AuditLog` | (see section 18) |

---

## 8. Pluggable framework packs

A framework is added by importing a YAML (or JSON) file; no code change is needed. Packs live in `Murshid/frameworks/` and can also be uploaded by a Platform Admin (global) or a Tenant Admin (tenant-specific).

```yaml
schema: murshid.framework/v1
code: SAMA-ITGF
version: "1.0"
issuer: { ar: "البنك المركزي السعودي", en: "Saudi Central Bank (SAMA)" }
name:   { ar: "إطار حوكمة تقنية المعلومات", en: "IT Governance Framework" }
maturityModel:
  levels:
    - { level: 0, name: { ar: "…", en: "…" }, description: { ar: "…", en: "…" } }
    # … levels 1–5
  criteria:                                  # generic criteria apply to every control
    - level: 3
      code: L3-FORMAL-CONTROLS
      text: { ar: "…", en: "Formal controls are defined and implemented." }
      evidence: [policy, procedure, approval-record]
domains:
  - code: "3.3"
    title: { ar: "…", en: "…" }
    controls:
      - code: "3.3.8"
        title: { ar: "…", en: "IT Incident Management" }
        principle: { ar: "…", en: "…" }
        requirements:
          - code: "3.3.8-01"
            type: process
            text: { ar: "…", en: "…" }
mappings:                                    # optional cross-framework links
  - { from: "SAMA-ITGF:3.3.8", to: "NCA-ECC:…", relation: partial }
```

The importer works like this:

- It validates the file against a Zod schema and gives line-level errors.
- It upserts by code, so it is idempotent.
- When content changes, it creates a new framework version, with a dry-run diff (added, changed and removed controls) so assessments can be carried over to the new version.
- Mappings to frameworks that aren't loaded yet are kept pending and linked when the other pack arrives.

CLI: `pnpm framework:import frameworks/sama-itgf.yaml [--dry-run]`.

**The ITGF seed** has 4 domains and 35 subdomains (3.1.1–3.1.9, 3.2.1–3.2.4, 3.3.1–3.3.11, 3.4.1–3.4.11), plus generic Level 3 criteria: formal controls; documented policy, standards and procedures; compliance monitoring; KPIs. Titles, principles, requirement text and level names will be taken from the official SAMA text in both Arabic and English; I won't paraphrase regulatory text from memory (see PLAN.md, open question 3).

**Empty stubs** (metadata only, no controls) are created for: SAMA Cyber Security Framework, SAMA Business Continuity Management Framework, Data Management (NDMO), AI governance, and anti-fraud. You will supply their content.

---

## 9. Maturity engine

The maturity engine is a set of pure, deterministic functions in `core/assessment/scoring`, fully unit-tested.

- **Evidence-backed level of a control:** the highest level L for which every criterion of levels 1 to L is met. A criterion is met when it has approved evidence that hasn't expired. Levels are cumulative, so Level 3 can't be claimed while a Level 2 criterion is missing.
- **Assessed level:** set when an assessor confirms a control assessment. AI suggestions never set it.
- **Live control status:** an approved assessment sets the baseline. After that:
  - Approved evidence raises the level when the evidence-backed level goes above it.
  - Expired evidence lowers the evidence-backed level and notifies the control owner.
  - Each tenant chooses whether changes driven by evidence apply automatically (the default, because evidence approval is itself a named human decision) or wait for an assessor to confirm them. The dashboard shows when the two levels drift apart.
- **Aggregation:** domain and framework levels default to the mean of their controls, shown to one decimal place, alongside the percentage of controls at or above target. Per tenant, aggregation can instead use the minimum or weighted values.
- **Department and person views** aggregate by control owner and owning department.
- **Planned versus actual:** milestone target levels give the planned curve, and `MaturitySnapshot` rows (written on every change and nightly) give the actual curve.
- **Simulation (Phase 5):** the same functions run on a copy of the state, with hypothetical tasks completed or delays applied. Nothing is written.

---

## 10. AI layer: providers, RAG and citations

### Interfaces

```ts
interface LLMProvider {
  readonly id: "anthropic" | "openai-compatible" | "mock";
  generate(req: GenerateRequest): Promise<GenerateResult>;            // text + citations
  generateStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>; // Zod-validated JSON
  stream(req: GenerateRequest): AsyncIterable<StreamEvent>;
}

interface EmbeddingProvider {
  readonly id: string;
  readonly dimensions: number;
  embed(texts: string[], kind: "query" | "document"): Promise<number[][]>;
}
```

The provider is resolved per tenant from its settings (`anthropic`, `openai-compatible` or `disabled`), and the model can be configured per feature. When AI is disabled, AI features are hidden and every workflow still works manually.

### Providers

**Anthropic** (default), using the official `@anthropic-ai/sdk`:

- Model `claude-opus-5-5`, with the effort level set explicitly per feature (lower for tagging and coaching, higher for roadmap generation). Streaming is used for long generations.
- Prompt caching for the stable system prompt and framework context.
- **Native citations** for advisor answers: retrieved chunks are passed as document or search-result content blocks with citations enabled, so each cited passage maps back to a `KnowledgeChunk` ID.
- **Structured outputs** for machine-readable results: roadmaps, level suggestions, coach reports, inspection findings. The API doesn't allow citations and structured outputs in the same request, so these schemas carry a `sourceChunkIds` field. The server rejects any ID that wasn't in the retrieved set.
- The server-side refusal fallback is enabled, and the stop reason is checked before content is read.
- Forced tool choice isn't used; current models reject it.

**OpenAI-compatible** (for on-prem and in-region use): connects to self-hosted inference servers such as vLLM, TGI or Ollama, which all expose this HTTP interface. It runs open-weight Arabic-capable models that the bank chooses and evaluates. These servers have no native citations, so the model is asked to cite chunk IDs, and the same validation is applied.

**Mock:** deterministic, fixture-driven responses. It is used for unit tests, CI and offline demos, so the demo runs without any API key.

### Knowledge ingestion

```
upload (PDF / DOCX / web page)
  └─▶ parse (PDF text with page numbers, DOCX via mammoth, HTML via readability)
  └─▶ normalize Arabic (strip diacritics, unify alef/yaa/taa marbuta forms) for the search fields only
  └─▶ structure-aware chunking: follow headings and clause numbers (e.g. 3.3.8), ~500–800 tokens, small overlap,
      keep the section path and page range
  └─▶ tag: clause numbers matched by rules; framework/domain/control suggested by AI; an admin confirms
  └─▶ licence gate: `summary_only` sources are summarized per section and only the summaries are stored as chunks;
      the original file is kept in restricted storage only if the tenant records that it holds a licence
  └─▶ embed (if an embedding provider is configured) and index (tsvector + trigram)
```

### Retrieval

Retrieval is hybrid:

- pgvector cosine similarity (HNSW), plus Postgres full-text search (the `arabic` and `english` text search configurations) and trigram similarity.
- The rankings are fused with reciprocal rank fusion.
- Results are filtered by tenant (via RLS), framework, control, language and licence status.
- A reranker can be added later behind the same interface.

### Grounding and citation policy

1. Every grounded statement must cite at least one chunk. Uncited paragraphs are detected after generation and flagged.
2. If no chunk scores above the relevance threshold, the answer is stored with `grounding: general`, and the UI shows a clear label: "General guidance, not from the knowledge base".
3. Citations show the source, section path and page. A verbatim quote is shown only when the source's licence status allows it.
4. AI proposes and humans decide. No AI output changes official state without a named human approval. This covers assessed levels, roadmaps becoming tasks, regulatory impacts and documents.

### Safety and data protection

- Uploaded documents and retrieved text are treated as untrusted data. They are kept apart from instructions, the AI has no tools that act on the system, and every output is schema-validated.
- An optional per-tenant redaction step runs before calls to an external provider. It masks national ID and iqama numbers, Saudi IBANs, phone numbers, email addresses and names from the user directory.
- **No tenant data is used to train models.** Anthropic's commercial API terms don't train on API inputs by default; retention follows the bank's contract, and zero data retention is available by agreement. Each bank's legal team needs to confirm this. For data that must stay in KSA, the tenant uses the self-hosted provider, or disables AI.
- Switching a tenant to an external provider requires a Tenant Admin acknowledgement that data will leave the deployment, and the acknowledgement is audited.
- Usage, cost and latency are logged per tenant in `AiInteraction`, with optional monthly quotas.

### Prompts and evaluation

Prompts are versioned TypeScript modules in `packages/ai/prompts`, and every `AiInteraction` records the prompt ID and version. Each framework has a small golden set of Arabic and English questions that checks citation presence, citation correctness and refusal to answer outside the knowledge base. CI runs it against the mock provider. Running it against a live provider costs money, so that only happens on request.

---

## 11. Workflow engines: tasks, reminders, escalations, SLA

- **State machines:** state machines for tasks, evidence, incidents, problems, changes and requests are defined declaratively in `packages/shared`. The server validates every transition, and every transition is audited.
- **Sweepers:** time-based work runs as BullMQ repeatable jobs that sweep indexed columns. There isn't one delayed job per task, which keeps the design robust at 50,000 tasks and makes rescheduling trivial.
  - Sweepers pick up rows with `FOR UPDATE SKIP LOCKED`, so several workers can run at once.
  - Each send carries an idempotency key, so nothing is sent twice.

  | Job | Schedule | Purpose |
  |---|---|---|
  | `outbox.relay` | continuous | Moves outbox events to queues. |
  | `reminders.sweep` | every minute | Sends reminders where `scheduled_for <= now()`. |
  | `escalations.sweep` | every 5 minutes | Applies escalation steps to overdue tasks. |
  | `sla.sweep` | every minute | Updates timers, marks at-risk items and breaches. |
  | `evidence.expiry` | nightly | Expires evidence past `valid_until`, lowers evidence-backed levels, notifies owners. |
  | `kpi.compute` | nightly + on demand | Computes automatic KPIs per period. |
  | `snapshots.maturity` | nightly | Writes maturity snapshots. |
  | `digest.weekly` | Sunday 08:00 tenant time | Weekly digest per user and executive summary. |
  | `cmdb.reconcile` | per configured schedule | Compares discovery imports with the CMDB. |

- **Business calendars:** the default workweek is Sunday to Thursday in `Asia/Riyadh`, with configurable working hours. Public holidays are entered per year by the Tenant Admin, because Eid dates depend on moon sighting. SLA clocks count business minutes and pause on configured statuses (for example "awaiting customer").
- **Breach prediction:** a ticket is flagged "at risk" when the business time used passes a threshold (75% by default), or when the historical 80th-percentile resolution time for its category and priority is longer than the time left. Both are simple and explainable.

---

## 12. Smart assignment and team health

The assignment engine is a pure function: (task, candidate pool, policy) → ranked candidates with a score breakdown. It is fully unit-tested with fixtures.

**Hard filters** (a candidate failing any of these is excluded):

- active membership;
- holds the execute permission in the task's scope;
- not on leave during the task window;
- would not exceed the capacity cap after assignment (120% by default);
- segregation of duties: not the reviewer of the same control.

**Score** (0–100). The weights below are defaults and can be configured per tenant.

| Factor | Weight | Source |
|---|---|---|
| Skill match | 30 | The control's required skills (control → skill map) against the person's skills and levels. |
| Certification match | 15 | For example, CISA for audit-heavy controls, CDMP for data controls, CISSP for security controls, ITIL for ITSM controls. |
| Department and domain fit | 15 | Owning department of the control; domain ownership. |
| Workload headroom | 20 | Remaining estimated hours due in the next 4 weeks ÷ capacity. |
| On-time rate | 15 | Last 90 days, smoothed so that people with few tasks aren't over- or under-rated. |
| Continuity | 5 | Already working on related tasks for the same control. |

**Output:**

- the top three candidates, each with a plain-language explanation;
- a suggested reviewer, also checked for segregation of duties;
- a suggested RACI. The default is: Accountable = control or domain owner, Responsible = chosen executor, Consulted = owners of related domains, Informed = PMO.

The manager accepts or overrides. An override requires a reason, and both the recommendation and the decision are stored in `AssignmentDecision` and the audit log.

**Team health:**

- **Load index:** a person's remaining estimated hours due in the next 4 weeks, divided by their capacity.
- **Flags:** overloaded above 100%, burnout risk above 120% or after 3 consecutive weeks above 100%, and more than 3 overdue tasks.
- **Rebalancing:** suggestions reuse the assignment engine to find candidates with headroom.

---

## 13. Evidence and the evidence coach

```
upload or link ─▶ coach check ─▶ submit ─▶ review (approve / reject + reason) ─▶ criteria met
                                                                                │
                                         task can close ◀── maturity recompute ◀┘
```

- **Evidence types:** uploaded files, links to system records (for example an ITSM change ticket), and evidence packages that the compliance bridge generates.
- **Coach, deterministic checks:** file type and readability; a date inside the period covered; a document owner and version; a review cycle or next review date.
- **Coach, AI checks:** whether there is a visible approval or signature block, and how well the content covers the control's requirements and the target level's criteria. The output is a coverage score with a list of missing items.

  The coach advises but never blocks: the submitter can fix the evidence or submit it anyway, and the coach report travels with the evidence to the reviewer.
- **Review:** the reviewer approves or rejects with a reason. Segregation of duties applies: the reviewer can't be the submitter or the task owner.
- **On approval:** the linked criteria count as met, maturity is recomputed, and a task whose required evidence is all approved can be closed.
- **Integrity:** every file is hashed with SHA-256 and stored immutably. A replacement is a new version, and the old version stays.
- **Expiry:** evidence past its review cycle expires automatically (see section 9).

---

## 14. ITSM and the compliance bridge

The ITSM module follows ITIL 4 practices. Every process is a state machine with SLA timers and an audit trail, and every record can be tagged to controls.

| Process | Main behaviour |
|---|---|
| Incident | Logging, categorization, priority from a configurable impact × urgency matrix, assignment groups, response and resolution SLAs, escalation. Major-incident flow: declare, notify, coordinate, resolve, then a post-incident report from a template and a linked problem. |
| Problem | Link incidents; RCA template (5 whys, fishbone); known-error database with published workarounds. |
| Change | RFC form, risk questionnaire → risk score and level, impact assessment. Standard changes are pre-approved from templates; normal changes go through CAB; emergency changes go through an emergency CAB with retrospective review. A security review step is required when risk is medium or higher, or a security-relevant CI is affected. Also: implementation and rollback plans, conflict detection (overlapping changes on the same CI, freeze windows) and a post-implementation review. |
| Release and patch | Release records grouping changes. Patch tracking by severity, with target dates from the tenant's severity policy, per-CI deployment status, approved exceptions and coverage reports. |
| Service catalog and requests | Catalog items with forms defined in JSON, approval flows (reusing the approvals module) and fulfilment groups. Arabic/English self-service portal. |
| CMDB | CI classes, relationships, dependency maps for critical services (recursive queries in Postgres, rendered as a graph), periodic reconciliation against imported discovery data. |
| SLA management | Policies, business-hours timers, breach prediction, monthly SLA reports. |
| Knowledge base | Articles linked to incidents and problems, with review dates. |

### Compliance bridge

**Bridge rules** map ITSM record types, filtered by attributes, to controls, KPIs and periodic evidence packages. A default rule set for ITGF ships as global data. Tenants can adjust it, so nothing is hard-coded.

The default mapping uses the codes from your brief. Titles shown are only those confirmed from SAMA's published text; the rest come from the official text in Phase 1.

| ITSM source | ITGF controls | Automatic KPIs (examples) | Evidence package (monthly by default) |
|---|---|---|---|
| Incidents | 3.3.8 IT Incident Management | Mean time to acknowledge and to resolve by priority; % within SLA; % of major incidents with a post-incident report | Incident register, major-incident reports |
| Problems | 3.3.9 Problem Management | % of P1/P2 incidents linked to a problem; average age of open problems; known errors published | Problem register, RCAs |
| Changes | 3.4.1, 3.4.2, 3.4.7 | % of changes with an approved CAB record; % emergency changes; change success rate; % with a rollback plan; % with a post-implementation review | Change register, CAB minutes |
| Patches | 3.4.9 Patch Management | Patch compliance within target by severity; mean time to patch | Patch coverage report |
| CMDB | 3.3.1, 3.3.2 | % of CIs with an owner; % reconciled in the last N days; % of critical services mapped | CMDB extract, reconciliation report |
| SLA | 3.3.3 | % of SLAs met per service | Monthly SLA report |

Each evidence package is rendered as PDF and XLSX, with a JSON manifest listing record IDs, counts and file hashes. It is attached to the control as `Evidence` of kind `itsm_package` and goes to a human reviewer like any other evidence. Tenants may enable auto-approval for packages whose KPIs meet target. As long as ITSM data keeps flowing, the Level 3 criteria for these controls ("compliance monitoring" and "KPIs") stay met without anyone collecting evidence by hand.

### Adapters for existing ITSM tools

```ts
interface ItsmAdapter {
  readonly kind: "servicenow" | "jira-sm";
  testConnection(): Promise<ConnectionStatus>;
  pull(recordType: ItsmRecordType, since: Date): AsyncIterable<ExternalRecord>;
  toLocal(record: ExternalRecord): LocalRecordDraft;   // field mapping, configurable per connection
}
```

Imported records are stored with an `ExternalRecordRef` and are read-only in Murshid, because the bank's tool stays the system of record. The compliance bridge treats imported and native records the same way. The real adapters come in Phase 6; the interface and an in-memory fake exist from Phase 4. As built in Phase 6, imports are one way and run on a per-connection schedule. Credentials are encrypted with a key ring, and every call goes through one outbound policy ([ADR 0025](adr/0025-integration-secrets-and-outbound-calls.md)).

---

## 15. Notifications and calendar

| Channel | MVP | Later |
|---|---|---|
| In-app | Notification centre and live updates over Server-Sent Events (Redis pub/sub) | |
| Email | SMTP (nodemailer) with bilingual RTL HTML templates; Mailpit captures mail in development | |
| Microsoft Teams | Stub adapter behind the `NotificationChannel` interface; logs the payload it would send | Phase 6: a Teams Workflows webhook per connection ([ADR 0025](adr/0025-integration-secrets-and-outbound-calls.md)) |
| Outlook calendar | ICS attachments for due dates and CAB meetings (works with any mail client, no Graph needed) | Phase 6: Graph calendar sync, Microsoft 365 connection per tenant |

Each user sets preferences per notification type and channel, and can choose quiet hours and digest mode. Reminders and escalations go through the same pipeline, so every channel behaves consistently.

---

## 16. Documents, reports and exports

- **DOCX:** the `docx` library, with right-to-left paragraphs and runs for Arabic.
- **PDF:** HTML rendered by headless Chromium (Playwright) in the worker. Fonts are embedded, so Arabic shaping, mixed-direction text, page numbers and headers render correctly.
- **XLSX:** ExcelJS, with right-to-left sheets for Arabic.
- **Rendering:** reports are rendered in the worker, stored in object storage and downloaded through presigned URLs. Every export is audited.
- **SAMA-ready report:** follows the framework hierarchy. For each domain and subdomain it shows the current and target level, the status of each criterion, evidence references, gaps and the action plan with owners and dates. If you have a specific template that SAMA or your clients use, the export will follow it (PLAN.md, open question 6).
- **Board report:** a short executive pack covering maturity trends, top risks and gaps, overdue items, SLA and KPI performance.

---

## 17. Front end: Arabic-first RTL design system

- **Locale and direction:** `ar` is the default locale and `en` the second, via next-intl without locale routing. `<html lang dir>` is set per locale, and every message lives in `apps/web/messages/{ar,en}.json` (a test keeps the two catalogues' keys identical). Domain text stored in the database (framework titles, role names) is `{ ar, en }` JSON.
- **Layout:** Tailwind logical properties only (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`); `scripts/check-rtl-classes.mjs` (part of `pnpm lint`) rejects `ml-`, `mr-`, `pl-`, `pr-`, `left-`, `right-`, `text-left` and `text-right` in app code. Radix's `DirectionProvider` wraps the app. Icons that show direction (arrows, chevrons) mirror in RTL.
- **Typography:** IBM Plex Sans Arabic for Arabic and IBM Plex Sans for Latin text, self-hosted from npm packages. No runtime font CDN, which keeps the CSP strict and data in the deployment.
- **Numbers and dates:** Latin digits by default, with Arabic-Indic digits as a user preference. Gregorian dates, with the Hijri (Umm al-Qura) date shown alongside on due dates and reports, using `Intl` with the `islamic-umalqura` calendar.
- **Components:** shadcn/ui, each checked in RTL, in `packages/ui`.
  - Charts: Recharts, mirrored in RTL.
  - Kanban: dnd-kit.
  - Gantt: a lightweight custom SVG timeline, so RTL behaviour stays under our control.
  - Calendar: FullCalendar, using only its MIT-licensed standard plugins.
  - Heat map: a custom grid component.
- **Visual identity:** a neutral Murshid palette (navy and teal, AA-contrast checked). It doesn't imitate SAMA's or any bank's branding. A tenant can add its logo.
- **Responsive:** desktop first. Tasks, approvals, evidence review and notifications get mobile layouts; there is no native app.
- **Accessibility (WCAG 2.2 AA):**
  - Radix primitives provide keyboard support and ARIA.
  - Visible focus states.
  - Colour is never the only signal: heat maps also show the level number.
  - Automated axe checks run in end-to-end tests.

---

## 18. Security, privacy and regulatory alignment

### Audit log

- **Writes:** every insert, update and delete on audited tables is captured by a Postgres trigger. The trigger records the actor, request ID and reason, which `withTenant` sets as transaction settings. Events that are not data writes (sign-in, export, AI suggestion shown, break-glass use) are written by the services. All of it goes to one `AuditLog` table.
- **Immutability:** triggers block `UPDATE`, `DELETE` and `TRUNCATE` on `AuditLog`.
- **Tamper evidence:** a per-tenant hash chain, where each row stores the hash of the previous row. Rows are written only through `app._audit_insert()`, which takes a per-tenant advisory lock so concurrent writers can't fork the chain. The worker re-verifies every tenant's chain nightly, and the audit viewer shows the result ([ADR 0004](adr/0004-audit-hash-chain.md)).
- **Scale:** Phase 1 ships one table indexed by tenant and time. Monthly partitioning and per-tenant retention are added before the first production rollout, when there is real volume to size them against.
- **Safety net:** a catalogue test fails if an audited table is missing its trigger.

### Controls

| Area | Measures |
|---|---|
| In transit | TLS 1.2+ externally, HSTS, TLS between services in production. |
| At rest | Encrypted database volumes (or the platform's TDE), S3 server-side encryption (SSE-S3 or KMS), application-level AES-256-GCM envelope encryption for integration secrets and other sensitive fields, with the key from a KMS or secret store and a rotation procedure. |
| Application | Zod validation on every input; CSRF protection (origin checks on server actions and route handlers); CSP with nonces; rate limiting; secure headers; file-type allowlist and size limits on uploads; optional ClamAV malware scanning before evidence is accepted. |
| Secrets | `.env` only in development (`.env.example` is committed with no secret values); a secret store in production; nothing secret in the repository or in logs. |
| Supply chain | Locked dependencies, `pnpm audit` in CI, pinned base images, an SBOM (Phase 6). |
| PDPL | Data minimization and purpose limitation; retention and deletion jobs; export of a person's data on request; records of processing; data stays in the deployment region unless a Tenant Admin explicitly enables an external AI provider (recorded acknowledgement). |
| SAMA cloud and outsourcing expectations | Deployable in a KSA cloud region or on-prem; no mandatory external SaaS dependency; the AI provider can be switched to self-hosted or disabled; full audit trail; tenant isolation tests in CI. |

The platform's own controls will be reviewed against the SAMA Cyber Security Framework during Phase 6 hardening. That review doesn't replace the bank's own assessment of Murshid as a vendor.

---

## 19. Performance

**Target:** dashboards load in under 2 seconds with 50,000 tasks and 100,000 ITSM records per tenant.

- **Indexing:** composite indexes start with `tenant_id`, plus partial indexes on open items (`status NOT IN ('done','cancelled')`, due date, breach time). RLS predicates are simple equality on an indexed column.
- **Pre-aggregation:** dashboards read pre-aggregated tables, not raw tasks or tickets:
  - maturity snapshots;
  - KPI measurements;
  - daily rollups per tenant, framework, domain, department and status.

  Domain events update these tables incrementally, and a nightly job rebuilds them.
- **Rendering:** React Server Components with streaming and Suspense, so the page shell renders immediately and each widget loads independently.
- **Queries:** lists use keyset pagination. Reports use hand-written SQL where Prisma would cause N+1 queries.
- **Caching:** Redis caches heavy read models, keyed by tenant and a version number that domain events bump.
- **Load testing:** k6 against seeded volumes, with a smoke run in Phase 4 and the full run in Phase 6. The target is p95 under 2 seconds for each dashboard request.

---

## 20. Observability

- **Logs:** pino JSON logs with `requestId`, `tenantId`, `membershipId`, route or job, and duration. PII and secrets are redacted by the logger configuration.
- **Tracing:** OpenTelemetry instrumentation for HTTP, Prisma, BullMQ and outbound AI calls, with optional OTLP export to the bank's collector.
- **Health:**
  - `/api/health/live` checks that the process is up.
  - `/api/health/ready` checks the database, Redis, object storage and queue lag.
  - The worker publishes a heartbeat.
- **Error tracking:** errors are captured through OpenTelemetry. An optional Sentry-compatible DSN can point to a self-hosted Sentry or GlitchTip, so no paid SaaS is required.
- **Business metrics:** queue depth, outbox lag, SLA sweeper delay, AI latency and cost per tenant.

---

## 21. Testing strategy

| Level | Tooling | What |
|---|---|---|
| Unit | Vitest | Maturity scoring, aggregation, assignment engine, segregation of duties, RBAC matrix and scopes, state machines, SLA business-time maths (weekends, holidays, pauses), escalation step selection, reminder scheduling, priority matrix, KPI calculators, framework pack validation, quick-win ranking. |
| Integration | Vitest + real PostgreSQL (separate test database) + Redis | Services through `withTenant`, RLS catalogue and isolation tests, audit triggers and hash chain, outbox relay, importer idempotency, retrieval ranking. |
| AI | Mock provider fixtures | Prompt and response contracts, schema validation, citation validation, grounding label; the golden set (against a live provider only on request). |
| End-to-end | Playwright (Arabic and English) | The demo click path for each phase; axe accessibility checks; RTL layout screenshots. |
| Load | k6 | Dashboard and list endpoints at target volumes. |

Definition of done for each phase: typecheck, lint, unit and integration tests and end-to-end smoke tests pass; the seed runs on a clean database; README, CLAUDE.md and docs/DEMO.md are updated.

---

## 22. Deployment

- **Images:** one application image with two commands (`web`, `worker`), plus the `migrate` release job.
- **Development:** Docker Compose runs `pgvector/pgvector:pg16`, `redis:7`, `axllent/mailpit` and, with `--profile app`, the app. MinIO is optional (`--profile s3`): its images left Docker Hub, and evidence files use the local driver by default.
- **Production reference:**
  - Kubernetes or OpenShift, with a Helm chart delivered in Phase 6. A single VM with Compose works for small pilots.
  - PostgreSQL 16 with pgvector (managed or self-run), Redis 7, S3-compatible storage (MinIO, Ceph or a cloud provider's object store), an SMTP relay, the bank's IdP, and optionally an LLM endpoint and an embedding server.

  All of these run in a KSA cloud region or on-prem. The only external dependency is an external AI provider, and only if a tenant chooses one.
- **Environments:** development, staging, production. Migrations run as `murshid_owner`; the app runs as `murshid_app`.
- **Backups:** point-in-time database recovery and object storage versioning. Restore drills are documented in Phase 6.

---

## 23. Decision log

Decisions taken while building Phase 1 have their own ADRs in [`docs/adr/`](adr/).

| # | Decision | Alternatives considered | Why |
|---|---|---|---|
| 1 | Self-contained `Murshid/` folder in this repo | New repo; merge into the root workspace | Matches the `Gold/` precedent; no impact on other products. |
| 2 | Modular monolith on Next.js + separate worker | Separate NestJS API | One deployable, no internal HTTP hop, simpler on-prem operation; domain code stays framework-free. |
| 3 | Better Auth | Auth.js (brief) | Auth.js is now maintained by Better Auth, with new projects pointed there; native SAML and per-tenant SSO. |
| 4 | Prisma ORM 7 + raw SQL for pgvector, RLS and triggers | Drizzle (used elsewhere in this repo) | You asked for Prisma; the gaps are confined to a few files. |
| 5 | Postgres RLS with transaction-local settings | Application-only filtering; schema per tenant | Defence in depth; fails closed; one schema keeps migrations and pooling simple. |
| 6 | Transactional outbox → BullMQ | Publish directly from request handlers | No lost or phantom events. |
| 7 | Sweeper jobs for reminders, escalations and SLA | One delayed job per item | Robust at volume; rescheduling is a column update. |
| 8 | Provider-agnostic LLM with native Claude citations and validated chunk IDs for structured output | Single provider; free-text answers | KSA residency option; every claim traceable to a source. |
| 9 | Hybrid retrieval (vector + Arabic/English full-text + trigram) | Vector only | Clause numbers and Arabic terms match well lexically; works without an embedding server. |
| 10 | Separate embedding provider; self-hosted multilingual model recommended | Paid embedding API | Data stays in KSA; no paid dependency without approval. |
| 11 | Pure-function engines (maturity, assignment, SLA) | Logic spread across handlers and SQL | Testable, explainable, reusable by the what-if simulator. |
| 12 | Chromium for PDFs | pdfkit, react-pdf | Correct Arabic shaping and bidirectional text. |
| 13 | Incremental schema per phase | Whole schema in Phase 1 | The model is designed up front (this document), but tables are added when code that uses them is tested. |
