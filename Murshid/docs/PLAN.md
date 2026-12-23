# Murshid (مُرشِد): Delivery Plan

> **Status: approved; Phases 1–6 built and reviewed.** The design is in [ARCHITECTURE.md](ARCHITECTURE.md). The open questions were answered with their defaults (D1–D6).

## How each phase works

1. I build the phase's milestones in order and commit after each milestone.
2. At the end of the phase, all of the following must pass on a clean database:
   - typecheck, lint, and unit and integration tests;
   - end-to-end smoke tests in Arabic and English;
   - the seed.
3. I update `README.md`, `CLAUDE.md` and `docs/DEMO.md` (the click path for the new features).
4. I stop and send you a summary: what works, what is stubbed, what failed or was skipped, and what comes next. The next phase starts only after your review.

Everything lives under `Murshid/` and is pushed to the development branch `claude/tender-gates-h4nu11`.

---

## Phase 0: Plan (this step)

**Deliverables:** `docs/ARCHITECTURE.md`, `docs/PLAN.md`.

**Decisions for you to approve** (details in ARCHITECTURE.md):

| # | Decision | My recommendation |
|---|---|---|
| D1 | Location | Self-contained `Murshid/` folder in this repo, like `Gold/`. |
| D2 | Backend shape | Next.js route handlers and server actions over framework-free domain modules, plus a separate BullMQ worker. No NestJS. |
| D3 | Auth library | **Better Auth instead of Auth.js** (native SAML and per-tenant SSO; Auth.js is now maintained by the Better Auth team, and new projects are pointed there). |
| D4 | ORM | Prisma ORM 7 as requested, with raw SQL for pgvector, RLS policies and triggers. |
| D5 | Schema timing | Full model designed now; each phase migrates its own tables. |
| D6 | Embeddings | A separate provider interface. A self-hosted multilingual model is recommended for production; keyword search plus a mock embedder is used until you choose. |

---

## Phase 1: Foundation

**Goal:** a running, secure, bilingual shell. You can sign in as different roles in Demo Bank and browse the ITGF framework in Arabic and English. Tenant isolation and the audit trail are proven by tests.

**Status:** built and reviewed. See [DEMO.md](DEMO.md) and the decision records in [adr/](adr/).

| # | Milestone | Deliverables |
|---|---|---|
| 1.1 | Workspace | `Murshid/` pnpm workspace (`apps/web`, `apps/worker`, `packages/{shared,db,core,ui}`; `ai` and `integrations` are added in Phase 2, when they get their first code); strict TypeScript; ESLint, Prettier, dependency-cruiser module rules; Vitest; `CLAUDE.md`; `README.md`; `.env.example`. |
| 1.2 | Local infrastructure | `docker-compose.yml` (Postgres 16 + pgvector, Redis 7, MinIO, Mailpit, app); application Dockerfile with `web`, `worker` and `migrate` commands; `pnpm dev` runs web and worker. |
| 1.3 | Database foundation | Prisma schema and migrations for identity, tenancy, RBAC, frameworks and maturity models, audit log, outbox and notifications. Database roles `murshid_owner`, `murshid_app` and `murshid_platform`. RLS policies; `withTenant`; the separate `auth` schema. |
| 1.4 | Audit log | Change-capture triggers; service-level audit events; immutability triggers; per-tenant hash chain and verification job; basic audit viewer page. |
| 1.5 | Authentication | Better Auth with email and password, TOTP for privileged roles, database sessions, idle and absolute timeouts, lockout and rate limiting. Per-tenant SSO configuration: OIDC tested end to end against a local mock OIDC server, SAML tested against a local test IdP (built: an in-process samlify IdP, since container images could not be pulled here; see ADR 0007). Just-in-time provisioning with group-to-role mapping. |
| 1.6 | RBAC and segregation of duties | Permission matrix; system roles from the brief (section 4); scoped role assignments; `can()`; segregation-of-duties policy engine; tenant switcher for consultants; break-glass grants for platform admins. |
| 1.7 | Framework packs | Pack schema and importer (validate, dry-run diff, idempotent upsert, versioning). CLI and admin upload. `frameworks/sama-itgf.yaml` with 4 domains, 35 subdomains and the Level 3 criteria. Empty stubs: SAMA CSF, BCM, Data Management (NDMO), AI governance, anti-fraud. |
| 1.8 | Design system and shell | Tokens; IBM Plex Sans Arabic and IBM Plex Sans; RTL-checked shadcn components; app shell (sidebar, top bar, tenant and locale switchers, notification bell); data table; empty states; framework browser (domains → controls → requirements and level criteria). |
| 1.9 | Operations basics | pino logging, OpenTelemetry wiring, `/api/health/live` and `/api/health/ready`, worker heartbeat, outbox relay. |
| 1.10 | Seed | **Demo Bank** (fictional) with about 40 users across IT, risk, compliance, internal audit and data. Departments, groups (teams, PMO, CAB, assignment groups), skill and certification profiles, role assignments covering every role. A consultant account with access to Demo Bank and a second fictional tenant used for isolation tests. |

**Tests:** RBAC matrix and scope evaluation; segregation-of-duties rules; framework pack validation and importer idempotency; RLS catalogue, isolation and raw-SQL tests; audit triggers, immutability and hash-chain verification; session timeout behaviour.

**Demo (docs/DEMO.md):**

1. Sign in as the Tenant Admin (Arabic UI), then as the CIO (English UI).
2. Browse ITGF 3.3 → 3.3.8 and its requirements and Level 3 criteria.
3. Sign in as the consultant and switch tenant.
4. Open the audit viewer and see the sign-ins and an admin change.
5. Show that the internal auditor can read but has no edit buttons.

**Stubbed in this phase:** no AI features; SSO is tested against local mock IdPs only (testing against a real Entra or AD FS tenant needs your IdP).

---

## Phase 2: Assess and plan

**Goal:** diagnose ITGF maturity with AI help and human confirmation, see it on a heat map, ask the advisor questions with citations, and produce an approved 12-month roadmap with quick wins.

**Status:** built on the mock AI provider and reviewed. See [DEMO.md](DEMO.md) §7 and ADRs 0008–0011. Changes from the plan: web pages are ingested by uploading the HTML file (fetching a URL is deferred, since it needs an outbound-fetch policy); uploaded files are kept as text and chunks, not as originals; the seeded assessment leaves 3.2.4 open for the wizard demo, because 3.3.8 is already confirmed.

| # | Milestone | Deliverables |
|---|---|---|
| 2.1 | AI layer | `LLMProvider` and `EmbeddingProvider` interfaces. Providers: Anthropic (`claude-opus-5-5`), OpenAI-compatible, mock. Per-tenant provider and model settings; `AiInteraction` logging; PII redaction step; external-provider acknowledgement. |
| 2.2 | Knowledge engine | Source and document upload (PDF, DOCX, web page). Parsing, structure-aware chunking, rule and AI tagging with admin confirmation, licence gate (summaries only for `summary_only` sources). Embedding, hybrid retrieval with reciprocal rank fusion. Source library admin pages. |
| 2.3 | Advisor | Chat grounded in the knowledge base, with citations (source, section, page) and the "General guidance, not from the knowledge base" label when retrieval finds nothing relevant. Best-practice view per control: what a mature implementation looks like and what evidence auditors accept. |
| 2.4 | Maturity engine | Cumulative evidence-backed level, assessed level, live control status, aggregation (mean, min or weighted), snapshots. |
| 2.5 | Assessment wizard | Per-framework wizard: AI-generated diagnostic questions per control, answers saved, document upload. AI suggests a level with rationale and gaps (structured output with validated source chunk IDs); the assessor confirms or changes it, with segregation of duties enforced. |
| 2.6 | Heat map | Current versus target by control, domain and framework; filter by department and owner; drill down to a control. |
| 2.7 | Approvals module | Generic approval flows (configurable steps, any-of or all-of, reasons, segregation of duties). |
| 2.8 | Roadmap and quick wins | Goal entry (for example "Level 3 in all ITGF controls in 12 months"). AI-generated roadmap: phases, milestones, dependencies, phase gates, effort. Editable before approval. Quick-win ranking (impact on maturity ÷ effort) with a 2×2 matrix. Approval by consultant and CIO. |
| 2.9 | Seed | Demo Bank ITGF assessment with mixed levels 1–3; an approved 12-month "Level 3 everywhere" roadmap. Knowledge base seeded only with content we may use: the ITGF text (once supplied) and original best-practice notes I write for the demo. Mock-provider fixtures so the whole demo runs without an API key. |

**Tests:** scoring and aggregation (cumulative rule, expiry, drift); quick-win ranking; roadmap schema validation and rejection of unknown chunk IDs; grounding label logic; licence enforcement (no verbatim text from `summary_only` sources reaches the UI); retrieval ranking on an Arabic and English fixture set; approval flow and segregation of duties.

**Demo:**

1. Run the wizard on 3.3.8 and review the AI level suggestion.
2. Confirm it as the assessor.
3. Open the heat map.
4. Ask the advisor in Arabic and see the citations; ask an off-topic question and see the general-guidance label.
5. Set the goal, generate the roadmap, review the quick-wins matrix, and approve as the CIO.

**Needs from you:** for live AI, a Claude API key, and `api.anthropic.com` allowed in this environment's network settings. Without them, Phase 2 is built and demoed on the mock provider.

---

## Phase 3: Execute

**Goal:** an approved roadmap becomes assigned work. Tasks move with reminders and escalations, evidence is coached and reviewed, and approved evidence raises maturity.

**Status:** built on the mock AI provider and reviewed. See [DEMO.md](DEMO.md) §6 and ADRs 0012–0016. Changes from the plan:

- Only the ITGF pack's level 3 criteria exist (working text), so evidence raises a control's level only to 3. Tasks targeting level 2 carry no criteria.
- The seeded level 3 roadmap now starts three months earlier, so part of it is already under way. Two rounds of control self-checks are seeded alongside it, to reach about 150 tasks in every state.
- Teams is a stub adapter until a Microsoft 365 tenant and an app registration are available.
- Evidence is stored with the filesystem driver here. The S3/MinIO driver is written but untested, because container images couldn't be pulled.
- The seed doesn't email its own history: it marks its outbox events processed.

| # | Milestone | Deliverables |
|---|---|---|
| 3.1 | Task generation | Approved roadmap items → tasks linked to control, target level and required evidence; dependencies carried over. |
| 3.2 | Tasks and groups | Task CRUD and state machine; groups and teams; assignment to a person or group; comments and mentions; dependency enforcement (blocked until predecessors are done; cycles rejected). |
| 3.3 | Views | Kanban (dnd-kit), list, Gantt (custom SVG, RTL), calendar (FullCalendar standard), all in Arabic and English and responsive; mobile layouts for "my tasks" and approvals. |
| 3.4 | Smart assignment | Ranking engine with hard filters and score breakdown; suggested reviewer and RACI; accept or override with reason; `AssignmentDecision` history. |
| 3.5 | Reminders and escalations | Reminder policies (default 7, 3 and 1 days before, plus due day); escalation chains (owner → manager → PMO); sweepers with `SKIP LOCKED` and idempotency. |
| 3.6 | Evidence | Upload and link evidence; immutable storage with SHA-256; evidence coach (deterministic and AI checks); review with reason and segregation of duties; expiry. Approval updates criteria and maturity; tasks close only when their required evidence is approved. |
| 3.7 | Notifications | In-app centre with live updates; SMTP email with bilingual RTL templates (Mailpit in development); Teams stub adapter; ICS calendar attachments; preferences. |
| 3.8 | Digests and health | Weekly digest per user; executive summary; team health indicator with overload and burnout flags and rebalancing suggestions; in-task AI help ("how do I do this?" returns the relevant template, example and citation). |
| 3.9 | Seed | About 150 tasks across all states, some overdue with escalations fired; comments; evidence that is approved, rejected and expiring; assignment decisions, including overrides. |

**Tests:** assignment engine (filters, weights, ties, segregation of duties, capacity cap); dependency and cycle checks; reminder scheduling and rescheduling when due dates move; escalation step selection; evidence state machine and task-closure gate; evidence approval → maturity update; team health thresholds; notification preferences.

**Demo:**

1. Generate tasks from the roadmap.
2. As the PMO, accept one assignment recommendation and override another, giving a reason.
3. As the executor, upload evidence and see the coach's findings.
4. As the reviewer, reject it once, then approve.
5. Watch the control's level rise on the heat map.
6. Open an overdue task to see its escalation trail, then the weekly digest in Mailpit.

---

## Phase 4: ITSM

**Goal:** an ITIL-aligned ITSM module whose records keep ITGF controls supplied with KPIs and evidence automatically.

**Status:** built and reviewed. See [DEMO.md](DEMO.md) §5, ADRs 0017–0020 and the first k6 smoke run in [load/phase4-smoke.md](load/phase4-smoke.md). Changes from the plan:

- The seed holds about 650 records rather than 500: about 320 incidents, 9 problems, 72 changes with 27 CAB meetings, 24 patches deployed server by server, 120 requests and 101 CIs. Busier recent days and two rough months give the queues and KPIs something to show.
- Evidence package PDFs are rendered by a local Chromium (`PDF_CHROMIUM_PATH`). Without it, a package has its workbook and manifest but no PDF.
- KPIs that describe a state rather than a month (CMDB ownership, reconciliation and mapped services) are measured during the month and kept once it ends, instead of being rebuilt from later data (ADR 0019). The current month is measured up to now.
- Every internal role can use the self-service portal (`itsm.request:submit`); the external consultant can't.
- Every new tenant gets the default SLA calendar and policies, bridge rules and KPI definitions when it is created, instead of on first use.
- Service error messages now have Arabic text everywhere, not only in ITSM. A catalogue is checked by a test so no new message ships English-only (ADR 0020).
- The ServiceNow and Jira adapters stay in Phase 6, as planned. The in-memory adapter exercises the sync and read-only rules.

| # | Milestone | Deliverables |
|---|---|---|
| 4.1 | Foundations | Business calendars (Sunday–Thursday, holidays), SLA policies and the timer engine (business minutes, pauses, breach prediction), priority matrix, per-tenant record numbering. |
| 4.2 | Incident | Logging, categorization, assignment groups, SLAs, escalation; major-incident flow with post-incident report. |
| 4.3 | Problem | Linking incidents, RCA template, known-error database. |
| 4.4 | Change and CAB | RFC with risk questionnaire and impact assessment; standard (templates), normal and emergency types; security review step; conflict and freeze-window detection; CAB scheduling, agenda, voting and minutes; implementation and rollback plans; post-implementation review. |
| 4.5 | Release and patch | Release records; patch tracking by severity with target dates, per-CI deployment, exceptions; coverage report. |
| 4.6 | Catalog and requests | Catalog items with JSON-defined forms and approval flows; Arabic/English self-service portal. |
| 4.7 | CMDB | CI classes and relationships; critical-service dependency map; reconciliation runs against imported discovery data (CSV in the MVP). |
| 4.8 | Knowledge base | Articles linked to incidents and problems. |
| 4.9 | Compliance bridge | Default ITGF bridge rules (incidents → 3.3.8, problems → 3.3.9, changes → 3.4.1/3.4.2/3.4.7, patches → 3.4.9, CMDB → 3.3.1/3.3.2, SLA → 3.3.3); control tagging; KPI calculators; monthly evidence packages (PDF, XLSX, manifest) sent for review; monthly SLA report. |
| 4.10 | Adapter interface | `ItsmAdapter` interface with an in-memory fake (real ServiceNow and Jira SM adapters in Phase 6). |
| 4.11 | Seed and smoke load test | About 500 ITSM records over 12 months with realistic distributions (incidents, changes, problems, patches; plus about 100 CIs, catalog items and requests), all tagged to controls. A first k6 smoke run. |

**Tests:** SLA business-time maths (weekends, holidays, pauses, time zone), breach prediction; priority matrix; change state machine and approval rules (requester ≠ approver, emergency path, security review trigger); freeze-window conflicts; every KPI calculator against fixtures; evidence package manifest and hashes; bridge rule matching.

**Demo:**

1. Raise a P1 incident, watch its SLA timer, and declare it a major incident.
2. Produce the post-incident report and link a problem.
3. Submit a normal change, run it through CAB, implement it and close it with a post-implementation review.
4. Open control 3.4.1 to see the change KPIs and this month's evidence package.
5. Approve the package and see the control's Level 3 criteria shown as met.

---

## Phase 5: Report and differentiate

**Goal:** leadership and SAMA-facing outputs, plus the features that set Murshid apart.

**Status:** built on the mock AI provider and reviewed. See [DEMO.md](DEMO.md) §4 and ADRs 0021–0024. Changes from the plan:

- **Read models.** The dashboards read a daily rollup table (tasks, evidence, incidents and SLA by tenant, framework, department and person) and maturity snapshots (ADR 0021). The worker rebuilds today's rollups every 15 minutes and once more at 23:58, and records each framework's closing maturity at 23:55. Past days are never recomputed. The seed reconstructs the last 30 days from task dates, and only the seed does this.
- **Exports** are built on request from live records rather than stored, and every download is audited with its format and language (ADR 0022). PDFs use the same local Chromium as the Phase 4 evidence packages.
- **Template library.** Six templates ship in code (a patch policy, the incident and problem procedures, an incident RACI, the IT Steering Committee charter and an ITSM KPI sheet). They are synced to the platform when the seed or the worker starts. Each save of a document is a new version. A document is approved by anyone holding `document:approve`, who can't be the person who sent it.
- **Inspection and regulatory watch.** The AI proposes, and people decide (ADR 0023). The inspector chooses the requests and writes the findings, but a fixed rubric sets the score, so the same answers always score the same. Gap tasks and regulatory tasks are created only when the approval completes. Murshid doesn't fetch circulars: the bank registers each one, and its text stays working text until it quotes the published wording.
- **Simulator.** It runs the maturity engine and the dependency graph in memory on today's state and writes nothing (ADR 0024). A slip moves tasks by calendar months. Overdue tasks move from today, and dependents move only by the delay their slack can't absorb.
- **Cross-impact map.** It shows real data only once a second full framework is imported with control mappings. Today's other packs are placeholders, so the page explains why it is empty.
- **The seed's timeline.** The Phase 2 assessment and the roadmap's approval are moved back to before the first roadmap task, in July, so the planned-against-actual chart covers the whole plan.

| # | Milestone | Deliverables |
|---|---|---|
| 5.1 | Dashboards | Maturity by framework, domain, department and person; planned versus actual over time; task progress and overdue items; SLA performance; KPI trends. Pre-aggregated read models. |
| 5.2 | Exports | SAMA-ready report (PDF, XLSX) and board report; Arabic and English; audited downloads. |
| 5.3 | Audit trail viewer | Full filtering (actor, entity, action, period), record history, hash-chain verification status, export. |
| 5.4 | Template studio | Template library (policies, procedures, RACI, committee charters, KPI sheets); AI tailoring with tenant context (name, structure, departments, size); DOCX and PDF output in Arabic and English; versions and approval workflow. |
| 5.5 | Mock SAMA inspection | AI acting as inspector for a chosen framework: requests evidence, asks probing questions, scores readiness. Produces a readiness report with gaps; one click turns gaps into tasks (after approval). |
| 5.6 | What-if simulator | "If we complete these tasks, what is our maturity?" and "If team X slips 2 months, do we hit the deadline?", using the maturity engine and the roadmap's dependency graph on a copy of the state. |
| 5.7 | Cross-impact map | One task's effect across frameworks through `ControlMapping`; ranks tasks that serve several frameworks. Shows real data once a second framework is imported. |
| 5.8 | Regulatory watch | Register a circular or framework update; AI proposes affected controls and new tasks; human approval creates them. |

**Tests:** read-model correctness against raw queries; export structure snapshots (including RTL); simulator results equal the engine on hypothetical state; template placeholder resolution and version history; inspection scoring rubric; regulatory impact → task creation only after approval.

**Demo:**

1. Show the board dashboard and export the SAMA report in Arabic.
2. Tailor and approve an incident management procedure from a template.
3. Run a mock inspection on 3.3 and turn two gaps into tasks.
4. Simulate a two-month slip for the infrastructure team.
5. Register a fictional SAMA circular and approve its proposed impacts.

---

## Phase 6: Scale

**Goal:** enterprise integrations, hardening and proven performance.

**Status:** built and reviewed. See [DEMO.md](DEMO.md) §3, ADRs 0025–0028, the load test
([load/phase6-load.md](load/phase6-load.md)), the security reviews ([security/](security/)) and the
operations guides ([ops/](ops/)). Changes from the plan, and what was not possible here:

- **Integrations are imports, one way.** ServiceNow and Jira incidents are copied into Murshid and
  stay read-only there, with a link back. The source tool stays the system of record (ADR 0025).
  Writing back is out of scope.
- **Teams posts through a channel's Workflows webhook**, not a Graph chat app: no tenant-wide app
  permission is needed. Outlook uses Microsoft Graph (`Calendars.ReadWrite`) for task due dates
  and CAB meetings.
- **Tested against local mocks only.** No real ServiceNow, Jira or Microsoft 365 tenant is
  reachable from this environment. The mocks follow the documented APIs, but the first real
  connection at a bank should be tried in staging.
- **Benchmarking** returns aggregates of at least five other banks from a database function, and
  only to banks that take part (ADR 0026). The demo's peers are seven fictional tenants.
- **SCIM** provisions users, not groups. Roles still come from the SSO group map or an
  administrator.
- **Open security follow-ups** (named in [security/ASVS-REVIEW.md](security/ASVS-REVIEW.md)):
  malware scanning of uploads, checking a file's content against its extension, a
  breached-password check, removing `style-src 'unsafe-inline'`, and an independent penetration
  test before production.
- **Load test.** The target is met (dashboards 0.81 s at the 95th percentile with 50 virtual
  users at 50,000 tasks and 100,000 ITSM records), after the tuning in ADR 0027. The test opens
  pages only: writes under load were not measured. The worker's sweeps were timed separately on
  the same data.
- **Deployment kit.** The chart passes `helm lint` and strict schema validation, and the image ran
  under the chart's constraints (read-only filesystem, uid 1000, no capabilities) against a
  freshly bootstrapped database: migrations, provisioning, sign-in, readiness and the worker's
  liveness check. It has not been installed on a real Kubernetes cluster, since none is
  available here. The image's Chromium layer (`WITH_PDF=true`) wasn't built here because the
  Debian mirrors are unreachable, so try that build in the bank's pipeline. A failed-migration
  recovery was rehearsed (UPGRADE.md).

| # | Milestone | Deliverables |
|---|---|---|
| 6.1 | Benchmarking | Opt-in, anonymized cohort comparison via `murshid_platform` aggregate functions, with a minimum cohort size (k ≥ 5) before anything is shown. |
| 6.2 | ITSM adapters | ServiceNow (Table API) and Jira Service Management import adapters with configurable field mapping, incremental sync, sync run history. |
| 6.3 | Microsoft 365 | Outlook calendar sync and a real Teams adapter via Microsoft Graph, behind the existing interfaces. |
| 6.4 | Hardening | Security review against OWASP ASVS and the platform's alignment to the SAMA CSF; CSP tightening; rate limits; key rotation procedure; SBOM; dependency audit; backup and restore runbook with a drill; optional SCIM provisioning. |
| 6.5 | Load tests | k6 at 50,000 tasks and 100,000 ITSM records; p95 under 2 seconds for dashboards; tuning; written results. |
| 6.6 | Deployment kit | Helm chart and on-prem installation guide (KSA cloud region or bank data centre), environment sizing guide. |

---

## Demo data, cumulative

| Phase | Added to Demo Bank |
|---|---|
| 1 | Tenant, about 40 users with departments, groups, skills, certifications and roles; ITGF pack; framework stubs; a second fictional tenant for isolation tests. |
| 2 | ITGF assessment (levels 1–3), approved 12-month roadmap, quick wins, knowledge base content we may use, mock AI fixtures. |
| 3 | About 150 tasks in all states (some overdue), comments, evidence (approved, rejected, expiring), escalations, assignment decisions. |
| 4 | About 650 ITSM records over 12 months (incidents, problems, changes and CAB meetings, releases, patches, requests), 101 CIs, SLA history, KPI measurements, evidence packages. |
| 5 | Maturity history and 30 days of rollups for the trend charts, a published policy from the template library, a scored mock inspection, a fictional regulatory update. |
| 6 | Seven fictional peer banks in the benchmark (Demo Bank takes part); ServiceNow, Jira, Teams and Outlook connections to local mocks, with a sync history and 12 imported incidents. |

All names, people and organizations in the seed are fictional. The seed refuses to run in production.

---

## Open questions

These change what I build. If you don't answer one, I'll use the default.

| # | Question | Default if unanswered |
|---|---|---|
| 1 | Is `Murshid/` inside this repository the right place, or do you want a separate repository? | `Murshid/` in this repo. |
| 2 | Do you approve **Better Auth** in place of Auth.js? | Better Auth. |
| 3 | **Official ITGF text.** I need the SAMA ITGF document (Arabic and English) to seed subdomain titles, principles, requirements and level descriptions accurately. Either attach the PDF, or allow `rulebook.sama.gov.sa` and `www.sama.gov.sa` in this environment's network settings (both are blocked now). | I seed the codes and structure, using only titles confirmed from SAMA's published text (3.3.8, 3.3.9, 3.4.9); the other titles are marked "pending official text" in the UI until supplied. I won't paraphrase regulatory text from memory. |
| 4 | **Live AI in development.** Do you want live Claude calls from Phase 2 (requires an API key, usage billed to your account, and `api.anthropic.com` allowed here)? Default model `claude-opus-5-5`; OK? | Mock provider until you provide a key. |
| 5 | **Embeddings.** Self-hosted multilingual model (free; needs a model download host such as `huggingface.co` allowed, or a server you run), Voyage AI (paid, so I won't add it without your approval), or keyword-only for now? | Keyword search plus mock embeddings; the vector path is tested but not used for ranking until you choose. |
| 6 | **SAMA report format.** Do you have a template that SAMA or your clients use for self-assessment submissions? | Structure follows the framework hierarchy (section 16 of the architecture). |
| 7 | **Reference sources.** Which sources do your clients hold licences for (COBIT, ISO 27001/22301/42001, DAMA-DMBOK, TOGAF, ITIL 4)? | All treated as `summary_only` until you mark them otherwise. NCA ECC, NIST CSF and NIST AI RMF are marked `public`, pending your confirmation of their terms. |
| 8 | **Branding.** Any logo or colour requirements for Murshid? | Neutral navy and teal palette; text logo. **Answered:** first Tiryaq's logo and colours (navy `#0B1F4B`, gold for the mark); see [brand/README.md](brand/README.md). The product was called Tiryaq ([ADR 0029](adr/0029-product-name-and-brand.md)); it is now QuPetra (كيوبترا), with its supplied logo and a sidebar in the logo's navy ([ADR 0032](adr/0032-qupetra-name-logo-and-navy-sidebar.md)). Murshid stays the code name. |

---

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Regulatory content is wrong or paraphrased | Seed only from the official text; mark anything unverified; a human approves every import. |
| Copyrighted standards shown verbatim | Licence status on every source; `summary_only` sources store summaries only; tests check that no verbatim text from them reaches the UI. |
| AI data residency and bank approval | Provider is switchable per tenant (external, self-hosted, disabled); redaction; acknowledgement required before external use; full AI interaction log. |
| Weak Arabic quality from models or embeddings | Arabic golden set from Phase 2; hybrid retrieval with Arabic normalization; provider and model can be changed per feature. |
| Better Auth SAML gaps with a bank's IdP | Test against a SAML test IdP in Phase 1; fallback is Keycloak in front as a single OIDC provider. |
| RLS overhead or Prisma transaction limits on heavy reports | Indexes led by `tenant_id`; pre-aggregated read models; heavy reports run in the worker with SQL; load tests in Phases 4 and 6. |
| Scope size | Strict phase gates; clean interfaces with stubs (Teams, Outlook, ITSM adapters) so later phases don't reshape earlier ones. |
| Network limits in this build environment | `api.anthropic.com`, `huggingface.co` and `sama.gov.sa` are currently blocked here. Everything is built to work with the mock provider and keyword retrieval, and I'll tell you when a host needs allowing. |

---

## Notes on this build environment

- Node 22, pnpm 10, Docker, PostgreSQL 16 and Redis 7 are available in the session container. If Docker can't run containers here, tests run against the local Postgres (with pgvector installed from the Ubuntu archive) and the local Redis.
- Paid services are never added without your approval. Everything in this plan runs on open-source components: Postgres, Redis, MinIO, Mailpit, Chromium, k6, and optionally Keycloak, ClamAV, a self-hosted LLM and a self-hosted embedding server. The Claude API, which you named as the default AI provider, is the exception, and it is used only once you supply a key.
