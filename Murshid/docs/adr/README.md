# Architecture decision records

Each record states a decision made while building Murshid, why, and what it costs. The
decision log in [ARCHITECTURE.md §23](../ARCHITECTURE.md#23-decision-log) lists the decisions
taken at planning time; these records cover the ones made or changed during the build.

| # | Decision | Status |
|---|---|---|
| [0001](0001-better-auth.md) | Better Auth for credentials, TOTP, sessions and per-tenant SSO | Accepted (Phase 1) |
| [0002](0002-rls-database-roles.md) | Row-level security with three database roles; RLS enabled, not forced | Accepted (Phase 1) |
| [0003](0003-locale-in-cookie.md) | Language from a cookie and the user's profile, not the URL | Accepted (Phase 1) |
| [0004](0004-audit-hash-chain.md) | Audit log written by the database, with a per-tenant hash chain | Accepted (Phase 1) |
| [0005](0005-sso-jit-role-source.md) | SSO just-in-time provisioning and role assignments that record their source | Accepted (Phase 1) |
| [0006](0006-framework-packs.md) | Framework content as versioned packs with a text status on every item | Accepted (Phase 1) |
| [0007](0007-saml-service-provider.md) | SAML service-provider settings: derived SP entity ID, signed assertions required | Accepted (Phase 1) |
| [0008](0008-ai-providers-and-keys.md) | AI providers behind one gateway; keys per deployment, a built-in mock by default | Accepted (Phase 2) |
| [0009](0009-knowledge-retrieval.md) | Hybrid retrieval in PostgreSQL, with search indexes kept in SQL | Accepted (Phase 2) |
| [0010](0010-advisor-privacy.md) | Advisor conversations are private to their author, enforced by the database | Accepted (Phase 2) |
| [0011](0011-approval-flows.md) | Approval requests snapshot their flow; a newer submission withdraws the older one | Accepted (Phase 2) |
| [0012](0012-assignment-engine.md) | A deterministic assignment engine whose every decision is recorded with its scores | Accepted (Phase 3) |
| [0013](0013-evidence-storage-and-maturity.md) | Evidence is content-addressed, immutable once decided, and moves maturity only through criteria | Accepted (Phase 3) |
| [0014](0014-reminders-and-escalations.md) | Reminders and escalations are planned rows, swept with SKIP LOCKED | Accepted (Phase 3) |
| [0015](0015-notifications.md) | Notifications: in-app rows first, then planned deliveries per channel | Accepted (Phase 3) |
| [0016](0016-task-views.md) | Task views: a custom SVG Gantt, FullCalendar's MIT build, dnd-kit for the board | Accepted (Phase 3) |
| [0017](0017-sla-clocks.md) | SLA clocks count business minutes in pure functions, and predict breaches with two explainable rules | Accepted (Phase 4) |
| [0018](0018-change-approval.md) | Changes are approved only by recorded CAB votes, with security review first and freezes checked at scheduling | Accepted (Phase 4) |
| [0019](0019-compliance-bridge-and-kpis.md) | The compliance bridge tags records to controls; snapshot KPIs freeze when a month ends; packages are evidence | Accepted (Phase 4) |
| [0020](0020-arabic-error-messages.md) | Service errors stay in English in code; an Arabic catalogue is attached at the edge and checked by a test | Accepted (Phase 4) |
| [0021](0021-reporting-read-models.md) | Dashboards read daily rollups and maturity snapshots; past days are never recomputed | Accepted (Phase 5) |
| [0022](0022-report-exports-on-request.md) | Reports are built on request from live records, and every download is audited | Accepted (Phase 5) |
| [0023](0023-ai-proposes-people-approve.md) | In the studio, the inspection and the regulatory watch, AI proposes and people decide | Accepted (Phase 5) |
| [0024](0024-what-if-simulator.md) | The what-if simulator reuses the maturity engine on an in-memory copy and writes nothing | Accepted (Phase 5) |
| [0025](0025-integration-secrets-and-outbound-calls.md) | Integration secrets are sealed with a deployment key ring, and every outbound call goes through one policy | Accepted (Phase 6) |
| [0026](0026-peer-benchmarking.md) | Peer benchmarking is opt-in, give-to-get, and computed in the database as aggregates of at least five banks | Accepted (Phase 6) |
| [0027](0027-performance-under-row-level-security.md) | Performance under row-level security: leakproof enum equality, aggregates in SQL, and an audit checkpoint | Accepted (Phase 6) |
| [0028](0028-deployment-and-readiness.md) | One image and a Helm chart; migrations run as a job; readiness accepts a database ahead and fails closed on a failed migration | Accepted (Phase 6) |
| [0029](0029-product-name-and-brand.md) | The product is called Tiryaq (ترياق); Murshid stays the code name | Superseded by 0032 |
| [0030](0030-two-themes.md) | Two looks, classic (the default) and motion, chosen per user; gold replaces teal as the accent | Accepted (after Phase 6) |
| [0031](0031-setup-wizard.md) | A setup wizard for a bank's first day: a derived document checklist, rule-based recommendations, any framework version | Accepted (after Phase 6) |
| [0032](0032-qupetra-name-logo-and-navy-sidebar.md) | The product is called QUPETra (كيوبترا), with its supplied logo; the classic sidebar takes the logo's navy | Accepted (after Phase 6) |
| [0033](0033-the-website-design.md) | The product wears the company website's design: one set of colours and fonts in both looks, its logo vectors and pictures, the spelling QuPetra | Accepted (after Phase 6) |
