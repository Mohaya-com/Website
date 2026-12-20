# Murshid's own security against SAMA CSF subjects

> **Murshid's self-mapping, not SAMA text.** This page describes how a Murshid deployment's
> own security relates to the subjects of the SAMA Cyber Security Framework. It quotes no
> requirement and gives no section numbers. The subject names follow the framework's structure
> as the team understands it, so check them against the official framework published by SAMA
> before relying on this page. It is input to the bank's own assessment of Murshid as a system
> (or a third-party product), not a statement of compliance.

Murshid helps a bank manage its compliance; this page is about the reverse question: what a
bank's cyber security function will ask about Murshid itself. "Murshid provides" lists what is
built and tested. "The bank provides" lists what depends on the deployment and the bank's own
processes.

## Cyber security leadership and governance

| Subject | Murshid provides | The bank provides |
| --- | --- | --- |
| Roles and responsibilities | System roles with documented permissions; tenant-defined roles; scoped grants; segregation of duties enforced in code | Who holds which role; periodic access reviews (Admin › Users and the audit trail support them) |
| Policy and awareness | In-product guidance; documented security design (ARCHITECTURE.md, ADRs, this folder) | The bank's own policies and training |

## Cyber security risk management and compliance

| Subject | Murshid provides | The bank provides |
| --- | --- | --- |
| Risk assessment of the system | ASVS self-review with named gaps (ASVS-REVIEW.md); dependency review (DEPENDENCIES.md) | The bank's risk assessment and acceptance of the named gaps |
| Compliance and audit | An append-only audit log with a per-tenant SHA-256 hash chain, verified nightly; filterable audit viewer and export; the restore re-verifies every chain | Internal audit's use of the trail; retention policy |
| Independent review | Code and documents available for review | An independent penetration test before go-live |

## Cyber security operations and technology

| Subject | Murshid provides | The bank provides |
| --- | --- | --- |
| Identity and access management | SSO (OIDC, SAML) with group-to-role mapping; SCIM 2.0 provisioning, so leavers lose access when the directory deactivates them; TOTP MFA required for privileged roles; lockout; session timeouts; break-glass with a reason and an audit trail | The identity provider, its MFA and joiner/mover/leaver process |
| Application security | Input validation, tagged SQL only, output encoding, a nonce-based CSP, security headers, rate limits, SSRF protection for integrations (ASVS-REVIEW.md) | A WAF or ingress policy, if the bank's standards require one |
| Change management | Migrations under version control; lint, type checks, unit, integration and end-to-end tests before each release; the SBOM per release | The bank's change approval for each upgrade (Murshid's own change module can record it) |
| Infrastructure security | Containers run as non-root; database roles with least privilege and row-level security; no superuser at runtime (the deployment kit in 6.6 adds NetworkPolicy and securityContext) | Hardened hosts or cluster; network segmentation; patching |
| Cryptography | AES-256-GCM envelope encryption for integration secrets, with a key ring and rotation; hashed tokens; TLS-only outbound integrations; HSTS (KEY-ROTATION.md) | TLS at the ingress; a KMS or HSM for the key ring if the bank's standards require one; key custody |
| Data protection and residency | Every tenant's data is separated in the database; no paid third-party service; AI calls are optional, use the provider the tenant configures, and redact personal data first; the mock provider needs no external call; peer benchmark shows aggregates only, from at least five other banks | Hosting in the Kingdom (a KSA cloud region or on-premises); choice of AI provider, or none |
| Secure disposal | Evidence files are written once and kept; a departed member's history stays, with their access removed | Retention periods; disposal of backups and media at end of life |
| Event management and logging | Structured JSON logs with request ids and redaction, ready for a SIEM; OpenTelemetry export (optional); audit export | The SIEM, its correlation rules and monitoring |
| Incident management | An incident module; the backup restore procedure with integrity checks (BACKUP-RESTORE.md) | The bank's incident response for Murshid itself |
| Vulnerability management | CycloneDX SBOM (`pnpm sbom`); `pnpm audit` reviewed with fixes and a recorded exception | Scanning the SBOM and images in the bank's tooling; the patch window |
| Backup and recovery | `pnpm backup`, `pnpm restore` with end-to-end verification, and a recorded drill (BACKUP-DRILL.md) | Point-in-time recovery on the database platform; off-site encrypted storage; drill schedule |

## Third-party cyber security

| Subject | Murshid provides | The bank provides |
| --- | --- | --- |
| Third parties used by Murshid | None required. Optional connections (the bank's ServiceNow or Jira, Microsoft 365, an AI provider, SMTP) are configured by the bank, stored encrypted, and listed in Admin › Integrations and Admin › AI | Due diligence on any provider it chooses to connect |
| Outsourcing and cloud | Runs on any Kubernetes or container platform, in the cloud or on-premises; there is no Murshid-operated service that holds bank data | The hosting arrangement and its approvals |
