# Phase 1 demo: foundation

What this shows: sign-in in Arabic and English, two-step verification, browsing the ITGF framework,
a consultant switching tenants, the audit trail, a read-only auditor and platform break-glass.

Everything here is fictional. **Demo Bank** and **Sample Finance Company** are not real
institutions; the people are invented; email addresses use the reserved `.example` domain.

The same steps run automatically in `e2e/phase1.spec.ts` (`pnpm e2e`).

## 1. Start

You need Node 22, pnpm 10, PostgreSQL 16 with pgvector, and Redis 7. With Docker:
`docker compose up -d` starts all of them (see the [README](../README.md)).

```bash
cp .env.example .env          # then set BETTER_AUTH_SECRET and, to demo TOTP, SEED_TOTP_SECRET
pnpm install
pnpm db:bootstrap             # roles, databases, pgvector (superuser connection)
pnpm db:reset                 # migrate and seed the demo tenants (about 10 seconds)
pnpm dev                      # web on http://localhost:3100, plus the worker
```

- All demo accounts use the password in `SEED_PASSWORD`.
- If `SEED_TOTP_SECRET` is set, the Tenant Admins and the platform admin have two-step
  verification switched on. The seed prints an `otpauth://` link for an authenticator app, or run
  `pnpm demo:totp` to print the current code.

## 2. Accounts

| Who | Email | Roles | UI language |
|---|---|---|---|
| Tenant Admin | `fahad.alqahtani@demobank.example` | Tenant Admin; Domain Owner for ITGF 3.1 and 3.2 | Arabic |
| CIO | `abdullah.alharbi@demobank.example` | CIO | English (saved on the profile) |
| Chief Internal Auditor | `hessa.aldawsari@demobank.example` | Internal Auditor | Arabic |
| External consultant | `layla.consultant@advisory.example` | External Consultant in both tenants | Arabic |
| Platform admin | `platform.admin@murshid.example` | Platform administrator (no tenant) | English |
| Others | 40 Demo Bank staff, for example `omar.alshehri` (Change Manager), `hind.alrashid` (Problem Manager), `mona.alhajri` (Service Desk), `noura.alshammari` (CRO), `reem.alzahrani` (PMO) | | |

Administration → Users lists everyone, with their department, roles and two-step status.

## 3. Script

### Step 1: Tenant Admin in Arabic, CIO in English

1. Open http://localhost:3100. You land on the sign-in page, in Arabic and right to left.
2. Sign in as the **Tenant Admin**. Enter the six-digit code when asked (`pnpm demo:totp`).
   - The dashboard greets "مرحباً، فهد القحطاني". The demo banner at the top says the data is fictional.
   - "أدوارك" (your roles) shows Tenant Admin and the two domain-scoped Domain Owner roles.
   - The sidebar has the Administration section; later-phase items are marked as coming later.
3. Sign out (avatar menu → تسجيل الخروج) and sign in as the **CIO**. The interface switches
   to English, left to right, because the CIO's profile is set to English. The language switcher
   in the top bar changes it at any time and remembers the choice.

### Step 2: ITGF 3.3 → 3.3.8

1. As the CIO, open **Frameworks**. SAMA ITGF 1.0 is loaded, with 4 domains and 35 controls. The
   five other frameworks are listed under "Awaiting content".
2. Open **IT Governance Framework**. Domain 3.3, **IT Operations Management**, lists 3.3.1 to 3.3.x.
3. Expand **3.3.8 IT Incident Management**:
   - Requirements: "Requirements are pending the official text."
   - Maturity criteria: the four Level 3 criteria (formal controls, documentation, compliance
     monitoring, KPIs), labelled **Working text**.
   - Titles that SAMA's official text hasn't confirmed yet show **Title pending** and
     **Pending official text**. Nothing is presented as official unless it is.
4. The side panel shows the maturity levels 0–5 and the generic criteria that apply to every control.

### Step 3: Consultant switches tenant

1. Sign in as the **consultant**. She belongs to two organizations, so Murshid asks which one.
2. Choose **البنك التجريبي** (Demo Bank). The top bar shows the current organization.
3. Open the organization menu in the top bar and choose **شركة التمويل النموذجية** (Sample Finance).
   The dashboard reloads for the other tenant, and none of Demo Bank's people or data are visible.
   Membership is re-checked on every request, and the switch is written to the audit log.

### Step 4: Audit viewer

1. Sign in as the **Tenant Admin** and open **المستخدمون** (Users). Find **سارة العتيبي**, choose
   **إدارة الأدوار** (Manage roles), add **مراجع** (Reviewer) and give a reason, for example
   "Covering the review queue during leave". A role change without a reason is refused.
2. Open **سجل التدقيق** (Audit log):
   - The green banner confirms the hash chain: every entry checked, no tampering found.
   - The newest entries include the role assignment with its reason, and the sign-ins from the
     steps above (actor, time, IP and request ID under "Show details").
   - Filter by action prefix `auth.` to see only sign-ins, sign-outs, failed attempts and
     tenant switches.
   - The seed's own inserts are there too, recorded as system actions.

### Step 5: Internal auditor reads but can't edit

1. Sign in as the **Chief Internal Auditor**.
2. Users, Groups, Roles, Frameworks and the Audit log all open, and every list is visible.
3. There are no **Manage roles** buttons, and **SSO** and **Framework packs** are missing from
   the menu. Opening `/admin/sso` directly shows
   "You don't have access to this page". The server enforces the same rules: the buttons are
   hidden because the actions would be refused.

## 4. More to show

- **Break-glass.** Sign in as the **platform admin**, who sees tenants but no tenant data. Open
  break-glass access on Demo Bank with a reason (10+ characters) and a duration. You can then
  enter Demo Bank read-only, with a warning banner on every page. The grant and the switch into
  the tenant are written to Demo Bank's audit log with the actor type "platform", so the
  tenant's own admins can see them.
- **Framework pack upload.** As the Tenant Admin, open Administration → Framework packs and upload
  a copy of `frameworks/sama-itgf.yaml` with a changed `code` and `name`. **Check changes** shows
  the diff without writing anything; **Import** applies it. Invalid YAML is reported with line
  numbers.
- **Lockout.** Five wrong passwords lock the account for 15 minutes; the audit log shows the
  failed attempts and the lockout.
- **SSO.** Administration → Single sign-on registers an OIDC provider with email domains and a
  group-to-role map. The integration tests run the full flow against a local mock OIDC server
  and, for SAML, an in-process test IdP: first sign-in creates the user, maps groups to roles
  and audits it; replayed, altered and wrongly signed SAML responses are refused.
- **Health.** http://localhost:3100/api/health/ready reports the database, migrations, Redis and
  the worker heartbeat.

## 5. Reset

`pnpm db:reset` drops the database, migrates and seeds again. It refuses to run when
`NODE_ENV=production`.
