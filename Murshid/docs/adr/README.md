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
