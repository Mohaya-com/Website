# QuPetra demo

**Setup wizard, a new bank's first day:** a Tenant Admin whose organization isn't set up starts
in a six-step wizard: choose the frameworks and their versions, name a team and an owner for each
domain, upload the documents the bank already holds (all at once with a suggested control and
type, or domain by domain), see the gaps, record what is kept elsewhere or does not apply, and
hand the rest to people as tasks. Every step carries recommendations worked out from what has
been recorded, and each required document says which maturity criteria it counts towards.

**Phase 6, scale:** ServiceNow and Jira Service Management imports with sync history, Teams and
Outlook through Microsoft Graph, an anonymous peer benchmark that shows nothing until five other
banks have a level, SCIM provisioning from the bank's directory, a strict Content-Security-Policy,
a load test at 50,000 tasks and 100,000 ITSM records, and a deployment kit (Helm chart, install,
upgrade and sizing guides) for a bank's own data centre.

**Phase 5, report and differentiate:** the board dashboard (maturity against plan, delivery,
departments, people, service management), the SAMA-ready compliance report and the board report as
Excel or PDF in Arabic or English, an audit trail you can filter, export and follow record by
record, a template studio that tailors policies and procedures for approval, a mock SAMA
inspection, a what-if simulator, and a regulatory watch that turns an approved circular into tasks.

**Phase 4, IT service management:** a year of Demo Bank's IT operations: incidents with SLA
clocks, major incidents and their reports, problems and known errors, changes through a
fortnightly CAB, releases, patches, a service catalog with approvals, and a CMDB. Every record
is tagged to the ITGF controls it evidences, and the monthly KPIs and evidence packages come
from them.

**Phase 3, execute and prove:** the approved roadmap becomes assigned work, with recommendations
the PMO can accept or override. Evidence goes past a coach and a reviewer. Approved evidence raises
the control on the heat map. Overdue work escalates, and everyone gets notifications and a weekly
digest.

**Phase 2, assess and plan:** a maturity assessment with AI-suggested levels that a named
assessor confirms, the maturity heat map, the compliance advisor with citations, and a 12-month
roadmap with quick wins approved by the consultant and the CIO.

**Phase 1, foundation:** sign-in in Arabic and English, two-step verification, browsing the ITGF
framework, a consultant switching tenants, the audit trail, a read-only auditor and platform
break-glass.

Everything here is fictional. **Demo Bank** and **Sample Finance Company** are not real
institutions; the people are invented; email addresses use the reserved `.example` domain.

The same steps run automatically in `e2e/phase1.spec.ts` to `e2e/phase6.spec.ts` and
`e2e/setup.spec.ts` (`pnpm e2e`).
The Phase 3 to Phase 6 tests make their own tasks, incidents, changes, documents, inspections,
circulars and SCIM users, so the seeded demo records below stay as they are for you.

**AI in this demo.** Demo tenants use QuPetra's built-in **mock** AI provider: deterministic
answers built from the knowledge base, with no API key and no data leaving the machine. Every AI
screen says so. To use Claude instead, set `ANTHROPIC_API_KEY` in `.env` (a paid service, billed
to that key's account) and choose Anthropic under Administration → AI settings.

## 1. Start

You need Node 22, pnpm 10, PostgreSQL 16 with pgvector, and Redis 7. With Docker:
`docker compose up -d` starts all of them (see the [README](../README.md)).

```bash
cp .env.example .env          # then set BETTER_AUTH_SECRET and, to demo TOTP, SEED_TOTP_SECRET
pnpm install
pnpm db:bootstrap             # roles, databases, pgvector (superuser connection)
pnpm db:reset                 # migrate and seed the demo tenants (about a minute)
pnpm dev                      # web on http://localhost:3100, plus the worker
```

- All demo accounts use the password in `SEED_PASSWORD`.
- Email goes to **Mailpit** at http://localhost:8025 (`docker compose up -d` starts it; SMTP on
  port 1025). The worker sends reminders, escalations, notification emails and the weekly digest.
  It doesn't email the seeded history, only what happens after you start it.
- The integration demo talks to local mocks of ServiceNow, Jira, Teams and Microsoft Graph.
  Start them in another terminal with `pnpm mock:integrations` (port 4010) before you sync.
  `SECRETS_KEYRING` and `MOCK_INTEGRATIONS_SECRET` must be set in `.env` when you seed (the
  `.env.example` values work); without them the seed skips the connections.
- If `SEED_TOTP_SECRET` is set, the Tenant Admins and the platform admin have two-step
  verification switched on. The seed prints an `otpauth://` link for an authenticator app, or run
  `pnpm demo:totp` to print the current code.
- **Two looks.** Every user starts in the classic look «كلاسيكي» (navy sidebar, the logo as a gauge, navy
  figure boxes). Open the user menu (the initials, top corner) and choose **حركة** (Motion) under
  «المظهر» for the other look: a floating tab bar with «المزيد» for the rest of the sections, a
  large greeting and five numbered dashboard sections. The choice is saved on the account, so it
  follows the user to another browser; choose «كلاسيكي» to go back ([ADR 0030](adr/0030-two-themes.md)).

## 2. Accounts

| Who | Email | Roles | UI language |
|---|---|---|---|
| Tenant Admin | `fahad.alqahtani@demobank.example` | Tenant Admin; Domain Owner for ITGF 3.1 and 3.2 | Arabic |
| CIO | `abdullah.alharbi@demobank.example` | CIO: second roadmap approver | English (saved on the profile) |
| PMO | `reem.alzahrani@demobank.example` | Transformation Office / PMO: goals and roadmaps | Arabic |
| Domain Owner 3.3 | `saad.alghamdi@demobank.example` | Domain Owner for ITGF 3.3; owns 3.3.1 and 3.3.6 | Arabic |
| Executor | `lama.alsubaie@demobank.example` | IT Governance Specialist: Control Owner (3.1.1, 3.1.2) and Task Executor | Arabic |
| Chief Internal Auditor | `hessa.aldawsari@demobank.example` | Internal Auditor | Arabic |
| Chief Compliance Officer | `khalid.aldosari@demobank.example` | CRO / CCO: reports, regulatory watch, approves inspection gaps | Arabic |
| Chief Risk Officer | `noura.alshammari@demobank.example` | CRO / CCO: approves regulatory impact | Arabic |
| External consultant | `layla.consultant@advisory.example` | External Consultant in both tenants: lead assessor, first roadmap approver | Arabic |
| Platform admin | `platform.admin@murshid.example` | Platform administrator (no tenant) | English |
| Sample Finance admin | `admin@sample-finance.example` | Tenant Admin of Sample Finance, which is seeded **not set up**: signs in to the setup wizard | Arabic |
| Others | 40 Demo Bank staff, for example `omar.alshehri` (Change Manager), `hind.alrashid` (Problem Manager), `mona.alhajri` (Service Desk), `noura.alshammari` (CRO), `reem.alzahrani` (PMO) | | |

The IT service management roles, all `@demobank.example`:

| Who | Handle | Does |
|---|---|---|
| Service desk supervisor | `mona.alhajri` | Leads first line; logs, routes and resolves incidents |
| Service desk agents | `ahmed.alfaifi`, `sara.alotaibi`, `hamad.alkhaldi`, `joud.alshahrani` | First line |
| Problem manager | `hind.alrashid` | Opens problems from recurring incidents, publishes known errors |
| Change manager | `omar.alshehri` | Assesses changes, chairs the CAB and the emergency CAB |
| CAB members | `saad.alghamdi` (infrastructure), `sultan.alqurashi` (applications), `ibrahim.alsulami` (cybersecurity) | Vote on normal changes |
| Security reviewers | `wael.albalawi`, `shahad.almalki` | Review security-relevant changes before the CAB |
| Resolvers | 13 engineers in network, servers, databases, core banking and security operations, e.g. `yousef.alanazi`, `nasser.albaqami`, `faisal.alenezi` | Work incidents and requests for their group |
| Request approvers | `abdullah.alharbi` (CIO), `noura.alshammari` (CRO), `omar.alshehri` | Approve catalog requests that need it |
| Catalog owner | `fahad.alqahtani` (Tenant Admin) | Maintains the catalog and the bridge rules |

Every internal employee, `lama.alsubaie` for example, can use the self-service portal. The
external consultant can't.

Administration → Users lists everyone, with their department, roles and two-step status.

## 3. Setup wizard script: a new bank's first day

Demo Bank is seeded as set up, so its Tenant Admin lands on the dashboard as before. **Sample
Finance** is seeded as a new customer would arrive: its Tenant Admin, `admin@sample-finance.example`
(same password; if the seed set up two-step codes, `pnpm demo:totp` gives the current one), lands
in the wizard. Only a Tenant Admin runs it (the
`setup:run` permission); others never see it. Progress is saved after every step.

The wizard runs once from a fresh seed. To show it again, run `pnpm db:reset`.

### Step 1: Frameworks and versions

1. Sign in as the Sample Finance admin. The dashboard sends you to **إعداد كيوبترا** (Set up
   QuPetra). **أكمل لاحقًا** (Continue later) opens the dashboard for the rest of the session;
   **إعداد كيوبترا** in the Administration menu brings you back.
2. Each framework is a card. ITGF shows **جاهز** with its domains and controls; CSF, BCM and the
   others show **بانتظار النص الرسمي** (Waiting for the official text): they can be chosen now and
   fill in once their official pack is imported. QuPetra does not invent their content.
3. Each card has a **الإصدار** (Version) list with every version that isn't retired. The newest is
   marked and selected. Picking another one pins it; leaving the newest means a new version is
   followed when it is imported.
4. The **توصيات كيوبترا** (QuPetra recommends) panel, on every step, is worked out from what you
   have recorded: here, start with the ready framework, what the stubs mean and how versions work.
   It is advice from fixed rules, not regulatory text.
5. Choose ITGF (and CSF, to see a stub's empty list later), then **التالي** (Next).

### Step 2: Teams and owners

1. One row per domain, with a team and an owner. Sample Finance has no teams yet, and the
   recommendations say so.
2. **فريق جديد** (New team) on domain 3.3 opens a dialog: a name in both languages, members and a
   lead. The new team is selected for that row. Choose an owner for 3.3, for example
   **هيفاء النمر**.
3. The recommendations count the domains still without an owner, and warn when one person owns
   most domains.

### Step 3: Documents

1. The bar shows how many of the required documents are held or don't apply: 245 for ITGF at the
   target level 3 (35 controls, seven document types from the level 1 to 3 criteria).
2. **دفعة واحدة** (All at once): choose several files. Each is read and gets a suggested control
   and document type, with a confidence and the reason. With the demo's mock AI the suggestion
   comes from the file name and text («من اسم الملف ونصه»). A name that starts with the code, such
   as `3.3.8 incident policy.txt`, gives a clear match. Under the type, QuPetra's general guidance
   on what that document should contain. Correct any row, remove the ones you don't want and
   **احفظ** (Save): the documents go to review like any other evidence.
3. **مجالًا مجالًا** (Domain by domain): one section per domain with its own recommendations (how
   many documents across how many controls, the most missing type, a missing owner). Controls are
   grouped by subdomain where a pack nests them (ITGF's current pack doesn't). Under each control
   is every document it needs, with its state and an **رفع** (Upload) button, and **ما المطلوب**
   (What is needed), which lists:
   - the maturity criteria the document counts towards, with their level and text status
     (**نص عمل**, working text, for ITGF's level 3 criteria);
   - QuPetra's general guidance on a good document of that type, labelled as not official text.

### Step 4: Gaps

A card per framework with its readiness, and per domain a control × document matrix: held, under
review, draft, does not apply, assigned or missing. **الضوابط ذات النواقص** (Controls with gaps)
is the default; **كل الضوابط** shows all. The recommendations count what is missing, under review
or still a draft, and name the least ready domain. CSF says it has no list until its official text
is imported.

### Step 5: Manual entry

For each missing document: **إدخال** (Enter) a link (to a document management system, for
example), a record in another system, or **لا ينطبق** (Does not apply) with a reason of ten
characters or more, which inspectors will read. **تراجع** (Undo) reverses «does not apply». The
recommendations warn when more than a fifth of the list is marked «does not apply».

### Step 6: Assign, then finish

1. One proposed task per control with missing documents, filled in with the domain's team and
   owner. Change any row, or select several and set a team, a person and a due date for all of
   them. The recommendations flag tasks with no person and suggest due dates in waves (policies
   first, reports last).
2. **أنشئ** (Create) makes the tasks, in the admin's name, and records it in the audit log. The
   owner sees them in their work like any other task, and evidence uploaded against them fills
   the checklist.
3. **أنهِ الإعداد وانتقل إلى لوحة المعلومات** (Finish) opens the dashboard; from now on the admin
   lands there. The wizard stays under Administration, where every step can be revisited.

## 4. Phase 6 script: integrate, compare and deploy

New in the sidebar: **المقارنة بالنظراء** (Peer benchmark) for the CCO, the CIO and the Tenant
Admin. New under Administration: **التكاملات** (Integrations) and **التزويد التلقائي (SCIM)**
(Provisioning).

What the seed adds (through the same services as the screens):

- **Seven fictional peer banks**, **بنك نظير وهمي (أ)** to **(ز)** (Fictional Peer Bank A to
  G), that take part in the benchmark with recent ITGF levels: five medium-sized and two large.
  Only four of them have a level for domain 3.4, so that row shows the "fewer than five banks"
  rule. They are invented tenants with no users. No real bank's name or data is used.
- **Demo Bank takes part**, in the medium band.
- **Four integration connections** to the local mocks:
  - ServiceNow and Jira switched on, with automatic sync off, so the demo syncs by hand;
  - Teams and Outlook switched off, so nothing calls a server that isn't running.
- **A sync history**: a ServiceNow run the server refused (401), then an import of 8 ServiceNow
  incidents and 4 Jira issues. If port 4010 was busy during the seed, there is no history.

### Step 1: Connect ServiceNow and Jira (Tenant Admin)

Start `pnpm mock:integrations` first. Then, as `fahad.alqahtani`, open Administration →
**التكاملات**.

1. **ServiceNow** shows **مرتبط** (connected), its field mapping, and the history: the refused
   run, then the import. The secret is never shown again, only replaced.
2. **اختبار الاتصال** (Test connection) answers **الاتصال يعمل.** **مزامنة الآن** (Sync now)
   finishes with **اكتملت المزامنة** and a new row in the history: nothing new, the same records
   unchanged.
3. Do the same for **Jira Service Management**.
4. Under ServiceNow's **تعديل الإعدادات** (Edit settings), change the instance URL to
   `https://169.254.169.254/latest` (the cloud metadata address) and save. It is refused before
   anything is sent: only HTTPS and public addresses, or hosts the deployment allows (ADR 0025).
5. **Teams** and **Outlook** are switched off (**متوقف**). Their test still reaches the mocks:
   the mock Teams channel receives a test card.

### Step 2: An imported incident (Tenant Admin or service desk)

ITSM → Incidents, search for **امتلاء مساحة قرص على خادم التقارير** (Disk full on the reporting
server). The incident is marked **مستورد من ServiceNow** (Imported from ServiceNow) and links to
the record in ServiceNow (**فتح في ServiceNow**). It has no edit actions: ServiceNow stays the
system of record. It still counts in the SLA report, the KPIs and the evidence packages like any
other incident.

### Step 3: Compare with peers (CCO)

As `khalid.aldosari`, open **المقارنة بالنظراء**.

- **مشارك** (Taking part). For each ITGF domain and the framework overall: Demo Bank's level,
  the peers' middle half (25th to 75th percentile) and median, and where Demo Bank sits.
- **Domain 3.4** reads **أقل من 5 بنوك** (fewer than 5 banks): only four other banks have a
  level there, and nothing is shown until there are five.
- **المقارنة مع** (Compare with) → **البنوك في فئتي (بنك متوسط الحجم)** (banks in my band): the
  five medium-sized peers. 3.1 still compares, 3.4 still doesn't.
- The CCO reads the comparison but can't change participation: **مدير المنشأة هو من يقرر مشاركة
  البنك.** (The tenant administrator decides whether the bank takes part.)
- The page explains the rules: aggregates only, at least five banks, levels under 180 days old,
  self-assessed rather than a regulator's rating (ADR 0026).

### Step 4: Leave and rejoin (Tenant Admin)

As `fahad.alqahtani`, open **المقارنة بالنظراء** and choose **إيقاف المشاركة** (Stop taking part).
The page now shows only Demo Bank's own levels: a bank that doesn't share doesn't see others.
Choose **بنك متوسط الحجم** (medium) as the size band and **المشاركة** (Take part) to rejoin.

The CIO (`abdullah.alharbi`) sees the same page in English. The executor (`lama.alsubaie`) is
sent to the "no access" page.

### Step 5: The platform's view (platform admin)

As `platform.admin@murshid.example`, open **/platform/benchmark**. It shows the number of
participants (8: the seven peers and Demo Bank) and the same aggregates, never a bank's name next
to a level.

### Step 6: Provision users from the directory (Tenant Admin)

Administration → **التزويد التلقائي (SCIM)**. Create a token named after your directory (say
"Entra ID"). It is shown once: copy it. Then, from a terminal:

```bash
TOKEN=msc_…   # the token you copied
curl -s -X POST http://localhost:3100/api/scim/v2/Users \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/scim+json" \
  -d '{"schemas":["urn:ietf:params:scim:schemas:core:2.0:User"],"userName":"new.joiner@demobank.example","displayName":"New Joiner","active":true}'
```

The person appears in Administration → Users, with no roles until an administrator grants them.
`PATCH` with `active: false` deactivates them, and `DELETE` removes them from Demo Bank. Back on
the SCIM page, the token shows its last use. Revoke it, and the same `curl` gets 401 at once.

### Step 7: Security and scale

- **Content-Security-Policy.** In the browser's developer tools, every page's
  `Content-Security-Policy` header carries a fresh nonce with `strict-dynamic` and no
  `unsafe-eval`; only the page's own scripts run. The e2e test injects markup with an inline
  handler and checks it is refused.
- **Load.** [docs/load/phase6-load.md](load/phase6-load.md): Demo Bank grown to 50,000 tasks and
  100,000 ITSM records, dashboards at 0.81 s at the 95th percentile with 50 virtual users on one
  process. To repeat it: [docs/load/README.md](load/README.md).
- **Security reviews.** [docs/security/](security/): OWASP ASVS, alignment with the SAMA Cyber
  Security Framework, dependencies and the SBOM.

### Step 8: Install it in a bank (platform team)

The deployment kit is in `deploy/`, and the guides are in `docs/ops/`. Start with
[INSTALL.md](ops/INSTALL.md), then [UPGRADE.md](ops/UPGRADE.md) and [SIZING.md](ops/SIZING.md).
Without a cluster, you can still render and check the chart:

```bash
helm template murshid deploy/helm/murshid --kube-version 1.30.0 --set existingSecret=murshid-env \
  --set config.APP_URL=https://murshid.bank.example --set config.S3_ENDPOINT=https://s3.bank.example
```

A real installation creates its first tenant with `pnpm provision` or the chart's provision job.
It holds no demo data, and AI stays off until the bank approves a provider.

## 5. Phase 5 script: report and differentiate

New in the sidebar: **التقارير** (Reports), **استوديو القوالب** (Template studio), **التفتيش
التجريبي** (Mock inspection), **محاكي السيناريوهات** (What-if simulator) and **الرصد التنظيمي**
(Regulatory watch). Each person sees the ones their roles allow: the executor sees none of them.

What the seed adds to Demo Bank (through the same services as the screens):

- **The timeline.** The assessment and the level 3 roadmap's approval are moved back to early
  July, before the first roadmap task starts, so the planned-against-actual chart spans the
  plan. No control has changed level since, and weekly maturity snapshots say so.
- **Daily rollups** for the last 30 days, so the delivery trends have a history. Past days are
  reconstructed from task dates; this is seed only, since a past day can't be recomputed from
  today's data. From then on the worker writes them.
- **A published policy:** **سياسة إدارة التحديثات الأمنية** (Patch management policy), created
  from the template library by the PMO, tailored by the (mock) AI, approved by the CIO and
  published. It has two versions.
- **A scored mock inspection** of domain 3.2, with two gaps still open. Domain 3.3 is left for
  you.
- **A fictional circular**, REG-0001, from **جهة رقابية افتراضية (للعرض فقط)** (a fictional
  regulator, demo only). Its title and summary say it is invented, and its text is marked as
  working text. It is analysed, with one of its three proposed impacts accepted.

The live steps below create the incident management procedure, the 3.3 inspection and a second
circular, none of which exist yet.

### Step 1: The board dashboard and the SAMA report in Arabic (CCO)

1. Sign in as **خالد الدوسري** (khalid.aldosari, Chief Compliance Officer) and open **التقارير**
   (Reports). As of today:
   - **SAMA-ITGF** is at 1.8 against a target of 3.0. The chart shows the roadmap's planned curve
     (dashed) against the actual level (solid) from July to the August 2027 deadline. By now the
     plan expects about 2.1, so the badge reads **متأخر عن الخطة** (Behind plan). The domain table
     shows the four ITGF domains.
   - **إنجاز المهام** (Task delivery) shows open, overdue and due-to-date tasks, with 30-day
     trends.
   - Maturity **by department** and **by owner**, with open and overdue work.
   - **إدارة الخدمات** (Service management) shows open incidents, records past SLA, evidence
     awaiting review, this month's SLA compliance and the month's KPIs against target.
2. Under **التصدير** (Exports), download **تقرير الامتثال: SAMA-ITGF** as **XLSX · عربي** and as
   **PDF · عربي**. The report covers maturity by domain and by control, with the evidence behind
   each level, the overdue remediation, the KPIs and the plan. It quotes no regulatory text: each
   control title says whether it is official, working or pending. **تقرير مجلس الإدارة** (Board
   report) works the same way in either language.
3. Open **سجل التدقيق** (Audit log) and filter the action by `report.`. Every download is there as
   **تصدير تقرير** (Report exported), with the format and language.

### Step 2: Tailor and approve the incident management procedure (PMO, then CIO)

1. Sign in as **ريم الزهراني** (reem.alzahrani, PMO) and open **استوديو القوالب** (Template
   studio). **وثائقنا** (Our documents) lists the seeded patch policy. Below it, **مكتبة
   القوالب** (Template library) holds the starting points:
   - the patch policy;
   - the incident and problem procedures;
   - an incident RACI;
   - the IT Steering Committee charter;
   - an ITSM KPI sheet.

   Each says it is QuPetra's text, not SAMA's.
2. Open **إجراء إدارة حوادث تقنية المعلومات** (IT incident management procedure). Highlighted
   words are placeholders. Choose **أنشئ الوثيقة** (Create document).
3. The new draft lists the placeholders that are still empty, and **أرسل للاعتماد** (Send for
   approval) stays disabled until all of them are filled in both languages. Choose **كيّف
   بالذكاء الاصطناعي** (Tailor with AI). The mock fills them from Demo Bank's own data: its name,
   the IT department, the service desk group and the P1 targets from the SLA policy. The version
   history shows a new version marked **اقتراح الذكاء الاصطناعي** (AI suggestion), with what
   changed. You can still edit any field and save a new version.
4. **أرسل للاعتماد** (Send for approval). The draft is locked while it is in review.
5. Sign in as the **CIO** (abdullah.alharbi, in English). Under **Approvals**, approve the
   document with a comment. Back on the document, it reads **Approved**, and the PMO can
   **Publish** it. **Download** gives the approved text as DOCX or PDF, in Arabic or English.
   The approver can't be the person who sent it.

### Step 3: A mock inspection of domain 3.3 turns two gaps into tasks (PMO, then CCO)

1. As the **PMO**, open **التفتيش التجريبي** (Mock inspection). The banner says it is a
   rehearsal: the inspector is simulated and the result is not a SAMA assessment. The seeded
   inspection of 3.2 is in the list.
2. Choose **SAMA-ITGF** and the scope **3.3 IT Operations Management**, then **ابدأ التفتيش**
   (Start the inspection). The inspector samples the controls most at risk, such as those below
   target or with overdue work, and asks for evidence and explanations for each one.
3. Answer one request and attach evidence already on file, then choose **قيّم التفتيش** (Score
   the inspection). A fixed rubric scores each answer from 0 to 3; **طريقة التقييم** (How it is
   scored) explains it. Readiness weighs the answers 70% and the controls' maturity 30%.
   Unanswered requests count as missing, so the gaps appear, each with a recommendation.
4. Tick two gaps under **الفجوات التي تتحول إلى مهام** (Gaps to turn into tasks) and choose
   **أرسلها للاعتماد كمهام** (Send for approval as tasks).
5. Sign in as the **CCO** (or the CIO: either can approve) and approve the inspection under
   **الاعتمادات** (Approvals). On the
   inspection, both gaps now read **أُنشئت مهمة** (Task created), with links to the new tasks.

### Step 4: What if the infrastructure team slips two months? (PMO)

1. Open **محاكي السيناريوهات** (What-if simulator). It runs on the same maturity engine and plan
   as the dashboards, and saves nothing.
2. Under **لو تأخر فريق** (If a team slips), choose **فريق البنية التحتية** (Infrastructure team)
   and 2 months, then **حاكِ التأخير** (Simulate the slip). The result shows:
   - the team's open tasks moved by two months, with overdue ones moved from today;
   - the tasks that depend on them, pushed only by what their slack can't absorb;
   - milestones that become late;
   - whether the deadline still holds, and the maturity expected at the deadline.
3. Under **لو أنجزنا هذه المهام** (If we complete these tasks), tick a few open tasks and choose
   **حاكِ الإنجاز** (Simulate completion). The engine counts their evidence as approved and
   shows the level before and after, by domain and by control.
4. **ما المهام التي تخدم أكثر من إطار؟** (Which tasks serve more than one framework?) opens the
   cross-framework map. Today it explains why it is empty: the other framework packs are
   placeholders, so there are no control mappings yet.

### Step 5: Register a fictional circular and approve its impact (CCO, then CRO)

1. As the **CCO**, open **الرصد التنظيمي** (Regulatory watch). The banner says QuPetra doesn't
   fetch circulars: the bank writes each update, and its text stays working text until it quotes
   the published wording. The seeded REG-0001 is in the list.
2. Open **تحديث جديد** (New update) and register a clearly fictional circular. Set the issuer to
   something like "جهة رقابية افتراضية", start the title with "تعميم افتراضي" and keep **نص عمل**
   (Working text). For example, a summary saying major incidents must be reported within two
   hours.
3. On the update, choose **حلّل بالذكاء الاصطناعي** (Analyse with AI). It proposes the affected
   controls (3.3.8 incident management for this example), why each is affected, and one to three
   tasks due before the effective date. **اقبل** (Accept) or **ارفض** (Reject) each proposal,
   then **أرسل للاعتماد** (Send for approval).
4. Sign in as **نورة الشمري** (noura.alshammari, CRO) and approve it. The person who registered it
   can't. The accepted impacts now list **المهام المنشأة** (Tasks created), each linked to its
   control and quoting the update's reference.

### The audit trail, record by record (internal auditor)

1. Sign in as the **Chief Internal Auditor** and open **سجل التدقيق** (Audit log). Filter by
   person, record type, action, record ID or dates. For example, choose the type **وثيقة**
   (Document).
2. **تاريخ السجل** (Record history) on any entry shows everything that happened to that record,
   oldest first: the document's creation, every version, the approval and the publication.
3. Under **التصدير** (Export), download the filtered entries, or all of them, as CSV or Excel
   (up to 10,000 entries, newest first). The export is itself audited (`audit.exported`).

The worker keeps the dashboards current: it rebuilds today's rollups every 15 minutes and once
more at 23:58, and records each framework's closing maturity at 23:55. It also syncs the template
library at startup.

## 6. Phase 4 script: IT service management

Open **إدارة خدمات تقنية المعلومات** (IT service management) in the sidebar. The tabs across the
top are the module's sections; each person sees the ones their roles allow.

What the seed adds to Demo Bank (it runs through the same services as the screens, so every
clock, history entry and control tag is real):

- **CMDB:** 101 configuration items: 10 business services, 15 applications, about 40 servers,
  10 databases, 16 network and security devices, and storage. Dependencies run from each
  business service down to its servers. Two discovery imports: one applied nine days ago, and one
  waiting for review, with a server whose OS version drifted and an unknown server
  (`srv-legacy-07`).
- **Incidents:** about 320 over twelve months, one or two a working day and monitoring alerts at
  weekends. The last three working days are busier, and most of their incidents are still open,
  so the queues have work in every state. Two rough months (nine months ago and last month) have
  more SLA breaches, which shows on the KPIs.
- **Major incidents:** four. Three have post-incident reports. Yesterday's outbound instant
  payments outage (**انقطاع المدفوعات الفورية الصادرة**) is resolved and waiting for its report.
- **Problems:** a recurring incident becomes a problem on its third occurrence. There are nine
  problems: three are known errors with published workarounds, one card-switch problem has a
  root cause analysis, and some are resolved or closed. Their later incidents are linked to them.
- **Changes:** about 70.
  - Standard changes from three templates (restart a service, extend a disk, renew an internal
    certificate).
  - Normal changes through a CAB every second Tuesday: 27 meetings with agendas, votes and
    published minutes. Each change went through assessment by the change manager and, when
    security-relevant, a security review.
  - Five emergency changes approved by the emergency CAB.
  - Three changes failed or were rolled back. Each one caused an incident that is linked to it.
  - The next CAB meeting is on Tuesday. Two changes are on its agenda and one is still waiting
    for assessment.
  - A draft core banking upgrade, and a change freeze on three critical services from day 8 to
    day 18 from today.
- **Releases and patches:** four releases (one in progress, one planned). 24 patches over twelve
  months, deployed server by server: one is overdue, a firewall patch runs under an approved
  exception, and development and test servers are marked not applicable.
- **Service catalog and requests:** nine catalog services, some with approval steps, and about
  120 requests. This week's are spread over every stage: awaiting approval, waiting in the
  queue, being fulfilled and done. About one in thirteen older requests was rejected.
- **Knowledge:** fourteen articles, including the published known errors.
- **KPIs and evidence:** twelve months of KPIs, and 21 evidence packages for the last three
  months (Excel, PDF and a signed manifest), each filed against its ITGF control.

### Step 1: An employee reports a fault (portal)

1. Sign in as **لمى السبيعي** (lama.alsubaie), who is not in IT. The ITSM section shows only
   **بوابة الخدمة الذاتية** (Self-service portal), the service catalog, knowledge articles and the
   overview.
2. Under **الإبلاغ عن عطل** (Report a fault), describe a problem, choose the urgency and press
   **إرسال البلاغ** (Send). The incident opens: it has a priority from the impact/urgency matrix,
   SLA clocks for response and resolution in business hours (Sunday to Thursday, 08:00–16:00),
   and is routed to the first-line service desk group.
3. Back on the portal, the incident is under **بلاغاتي** (My incidents). Opening **الحوادث**
   (Incidents) directly shows the "no access" page: the queues belong to the service desk.
4. Open **دليل الخدمات** (Service catalog), pick **صلاحية الشبكة الافتراضية الخاصة** (VPN access)
   or **جهاز محمول** (Laptop), fill in the form and submit. Requests that need approval go to the approver's **الاعتمادات** (Approvals)
   inbox.

### Step 2: The service desk works the queue (service desk)

1. Sign in as **منى الهاجري** (mona.alhajri). **الحوادث** (Incidents) opens on the open queue.
   Each row shows the priority, the assignee and the SLA state; the views switch between open,
   mine, major and all.
2. Open Lama's incident. Under **تغيير الحالة** (Change status), move it to **قيد المعالجة**
   (In progress): the person starting work takes it, and the response clock stops. Then move it
   to **محلول** (Resolved) with a resolution code and notes. The history shows each step with
   who and when, and **الضوابط المرتبطة** (Linked controls) shows the ITGF controls this record
   evidences.
3. Open the instant payments major incident from the **الجسيمة** (Major) view. It is resolved,
   but it can't be closed until its **تقرير ما بعد الحادث** (Post-incident report) is written.
   Fill in the summary, impact, timeline and root cause; leave **فتح مشكلة لمتابعة السبب الجذري**
   (Open a problem) ticked, and a problem is opened from it for the problem manager.
4. Open a known error from **المشكلات** (Problems) as `hind.alrashid` to see the root cause, the
   workaround and the incidents linked to it.

### Step 3: A change through the CAB (change manager)

1. Sign in as **عمر الشهري** (omar.alshehri). Open **التغييرات** (Changes) and **طلب تغيير جديد**
   (New change). Fill in the plans and the planned window, then save the draft.
2. Move it to **مُقدَّم** (Submitted) without answering the risk questions: it is refused with
   "أجب عن جميع أسئلة تقييم المخاطر." Answer them under **تحرير الطلب** (Edit), and the risk level
   and score appear. Submit again: the change goes to assessment.
3. Give a change on core banking, card payments or instant payments a planned window between
   day 8 and day 18 from today. On submission the change page warns about the period-end freeze;
   scheduling it is refused until the window moves (an emergency change may go ahead, because this
   freeze allows emergencies).
4. Open **مجلس التغيير** (CAB). Tuesday's meeting lists its agenda. Past meetings have
   attendees, each member's vote and published minutes. CAB members (for example
   `saad.alghamdi`) vote from the change's page; the change is approved once the board's votes
   are in, never by a status change.
5. **تقويم التغييرات** (Change calendar) shows the month's scheduled changes, CAB meetings and
   freeze windows.

### Step 4: Patches, requests and the CMDB

1. **التحديثات** (Patches): the overdue network patch is flagged. The firewall patch shows its
   approved exception, with the reason and expiry. Each patch lists its servers, with the
   deployment state of each.
2. As **عبدالله الحربي** (abdullah.alharbi, CIO), open **الاعتمادات** (Approvals): catalog
   requests that need the CIO's approval are waiting there, each linked to its request.
3. As **منى الهاجري**, open **قاعدة بيانات الإعدادات** (CMDB) and the pending discovery import
   under reconciliation. It shows the drifted server and the unknown one, and **تطبيق** (Apply)
   updates the CMDB. A business service's page shows what it depends on.

### Step 5: KPIs, the SLA report and evidence packages (CIO, in English)

1. Sign in as the **CIO** (abdullah.alharbi), whose interface is in English. Open **KPIs and
   packages**. Each KPI card shows this month's value against its target, a six-month trend, the
   numerator and denominator, and the controls it supports. Mean time to resolve (target 8
   hours) misses in the months with long, breached incidents, and the average age of open
   problems is high because three known errors are still open: the demo has things to improve.
2. Go back a month with the month navigation. The evidence packages for that month are listed
   per control: download the PDF, the Excel workbook or the manifest. The manifest holds a
   SHA-256 for every file, so an auditor can check nothing changed.
3. **Service levels** shows the monthly SLA report per policy and priority; **Download as Excel**
   gives the same report as a workbook.
4. Open ITGF control **3.3.8** from the maturity heat map. Its **IT service measurements** panel
   shows the KPIs and packages that evidence it.

The worker keeps this running:

- Every minute it re-evaluates the running SLA clocks. When one is at risk or breached, it
  notifies the assignee and the group lead.
- Every hour it closes incidents and requests that have stayed resolved for the set number of
  days.
- Each morning it reopens patches whose exception has lapsed.
- Each night it refreshes the month's KPIs. On the tenant's package day (the 1st by default) it
  closes the previous month and generates that month's evidence packages.

## 7. Phase 3 script: execute and prove

What the seed adds to Demo Bank:

- **About 160 tasks** in every state:
  - work from the approved level 3 roadmap (its start was moved three months back, so part of
    it is already under way);
  - two rounds of control self-checks;
  - twelve internal audit findings;
  - three backlog ideas;
  - one cancelled duplicate.

  Overdue tasks have escalations: 47 steps fired, some acknowledged. Tasks have comments, and
  ten assignments were overrides with a reason.
- **Evidence:**
  - about 75 approved records;
  - 15 rejected, each followed by a better version;
  - some submitted and waiting for review;
  - some drafts;
  - a few that expire within two weeks, and three already expired.

  The files are stored under their SHA-256.
- **People:**
  - **بندر الحارثي** (network engineer) is on leave from the coming week. The engine leaves him
    out of tasks in that window.
  - **محمد اليامي** works part-time (20 hours).
  - The busiest person is marked as seconded with reduced capacity. In the current seed that's
    **وائل البلوي**, who shows as overloaded with a burnout risk. Six weeks of workload history
    are seeded.
- **The demo task, T-0031** "تطبيق الضوابط الرسمية في المجال 3.1" (Implement formal controls in
  domain 3.1):
  - It is linked to **3.1.2**, assessed at level 2 with a target of 3, and requires one evidence
    item.
  - Its executor **لمى السبيعي** has started it, and **فهد القحطاني** reviews it. Its
    prerequisites are done.
  - No control has an evidence-backed level yet, so this task shows the first one.

Two ready-made files for the evidence steps are in [docs/demo/](demo/):

- `evidence-3.1.2-draft.txt`, a weak draft;
- `evidence-3.1.2.txt`, a record that covers the four level 3 criteria, with owner, approval,
  version and period.

### Step 1: From roadmap to tasks (PMO)

1. Sign in as the **PMO** (reem.alzahrani). Open **خرائط الطريق** (Roadmaps) and the active level
   3 roadmap.
2. **توليد المهام** (Generate tasks) makes one task per item and control. Each task gets its
   dates, its dependencies, the evidence it needs (mapped to the maturity criteria) and its RACI.
   Running it again adds only what's missing, so on the seeded roadmap it reports few or none.
   **عرض مهام هذه الخريطة** (View this roadmap's tasks) opens the timeline.
3. Open **المهام** (Tasks) and switch between the views:
   - **لوحة**: a board by status. Drag a card or move it with the keyboard. A move the server
     refuses (a prerequisite not done, evidence not approved) stays put, and the reason is shown.
   - **قائمة**: a filterable list. **المتأخرة فقط** (Overdue only) shows the overdue work.
   - **مخطط زمني**: a Gantt that runs right to left in Arabic, with dependency arrows and today's
     line.
   - **تقويم**: due dates by month.

### Step 2: Accept a recommendation, override another (PMO)

1. Still as the PMO, choose **مهمة جديدة** (New task):
   - control 3.3.8;
   - target level 3;
   - a due date a month away;
   - one required evidence item.
2. The **الإسناد** (Assignment) panel ranks the people who can take it. Each has a score from 0 to
   100, with the points from skills, certifications, domain fit, workload, on-time record and
   continuity. People who can't take it are listed under **غير مؤهلين** (Not eligible), with the
   reason: on leave, over capacity, no permission, or the task's reviewer.
3. Under **اختيار شخص آخر** (Choose someone else), pick the second candidate. Give a reason, for
   example "المرشح الأول مشغول بترحيل النظام المصرفي حتى نهاية الشهر.", then **إسناد**. The task
   records "… بدلًا من …" (… instead of …) with the reason. An override without a reason is
   refused.
4. Create a second task and accept the top recommendation, then make the first suggested reviewer
   the reviewer. **صحة الفريق** (Team health) lists the latest overrides.

### Step 3: Evidence and the coach (executor)

1. Sign in as **lama.alsubaie**. **عملي** (My work) is laid out for a phone: overdue, due within 7
   days, later, and what she has to review. T-0031 is there.
2. Open T-0031. The page shows the control, the target level, the required evidence, the
   prerequisites (all done), the RACI and the comments. **مساعدة في هذه المهمة** (Help with this
   task) gives steps and what the evidence should show.
3. Under the evidence form, give a title. Choose `docs/demo/evidence-3.1.2-draft.txt`, then
   **رفع وفحص** (Upload and check).
4. The evidence page opens with **مرشد الأدلة** (Evidence coach):
   - The file checks: readable text, period, valid-until date.
   - The AI review says **يحتاج إلى تحسين** (Needs work): no owner, no approval, no date, and
     criteria not covered.
   - The coach advises only. A reviewer decides.
5. **تقديم للمراجعة** (Submit for review). Back on the task, move it to **قيد المراجعة** (In
   review). Fahad gets a notification.

### Step 4: Reject once, then approve (reviewer)

1. Sign in as **fahad.alqahtani** and open **الأدلة** (Evidence), or the notification. Open the
   submitted record and reject it with a reason, for example "لا يظهر اعتماد السجل ولا الفترة
   التي يغطيها.". Rejecting needs a reason.
2. Sign in as **lama.alsubaie** again. The record shows **مرفوض** (Rejected) with the reason. Upload
   `docs/demo/evidence-3.1.2.txt` from that page. It becomes version 2 of the same evidence
   number, and the coach now says **كافٍ على الأرجح** (Likely sufficient), with all four criteria
   covered. Submit it and move the task to review again.
3. As **fahad.alqahtani**, approve version 2:
   - The record becomes **معتمد** (Approved). Its **بصمة SHA-256** (SHA-256 fingerprint) is
     checked again on every download.
   - The task closes as **منجزة** (Done), because its required evidence is now approved.
   - Segregation of duties: Lama can't approve her own evidence. A control's owner reviewing
     that control's evidence needs an override.

### Step 5: The control rises on the heat map

1. Open **خريطة النضج** (Maturity heat map). **3.1.2** is now at level 3, its target.
2. Open 3.1.2:
   - Assessed level 2.
   - **المدعوم بالأدلة** (Evidence-backed) 3, from the approved evidence linked to the level 3
     criteria.
   - A **الأدلة تشير إلى مستوى أعلى** (Evidence points to a higher level) badge, since the
     assessment hasn't caught up yet.
   - A new snapshot in the history with the source **أدلة** (Evidence).

   With the tenant's maturity setting on "confirm" instead of "auto", the evidence-backed level
   would be shown but the live level would wait for an assessor.

### Step 6: Escalations, notifications and the digest (PMO, CIO)

1. As the **PMO**, open **المهام** → **قائمة** → **المتأخرة فقط**. Rows marked **مصعّدة**
   (Escalated) have fired escalation steps. Open one: **سجل التصعيد** (Escalation trail) lists
   each step with when it fired, to whom, and whether it was acknowledged. The default chain is
   owner and reviewer after 1 day, the manager after 3, and the PMO after 7.
2. **صحة الفريق** (Team health):
   - Load against capacity per person for the next four weeks.
   - The overloaded and burnout-risk flags.
   - Who is on leave.
   - Suggestions to move not-yet-started work to a colleague with headroom (**إعادة الإسناد**).
3. **الإشعارات** (Notifications) is the in-app centre. The bell updates live.
4. **إعدادات الإشعارات** (Notification settings):
   - Choose email and Teams per notification type. In-app is always on.
   - Set quiet hours. Emails held for quiet hours go out when they end.
   - **أرسل لي ملخصي الآن** (Send me my digest now) sends the weekly digest at once. Open
     http://localhost:8025 to read it in Mailpit, in Arabic and right to left.
   - Emails about a task or review assigned to you carry a calendar (.ics) attachment for the
     due date.
5. Sign in as the **CIO** (English). The dashboard's **Executive summary** shows the week across
   the bank: open, overdue and escalated work, evidence awaiting review, and maturity movement.
   **Tasks → Timeline** is the same Gantt, left to right.

## 8. Phase 2 script: assess and plan

What the seed adds to Demo Bank:

- **Knowledge base.** One source, "QuPetra practice notes (demo)": two short documents (English
  and Arabic) of QuPetra's own practice notes. They say at the top that they are not SAMA text.
  No regulatory text is loaded, because none has been supplied yet.
- **Baseline assessment** of all 35 ITGF controls by the consultant: 32 confirmed at levels 0–3,
  two with an AI suggestion waiting for confirmation (3.4.10, 3.4.11), one not started (3.2.4).
  For 3.2.3 the consultant confirmed a lower level than the AI suggested, so its AI decision is
  recorded as "modified". Every control has an owner.
- **Two goals.** "Level 3 in every ITGF control within 12 months", with a roadmap the consultant
  and the CIO approved, and "Level 4 within 24 months", whose roadmap the consultant approved
  and that waits for the CIO.

### Step 1: The assessment wizard

1. Sign in as the **consultant** and choose **البنك التجريبي**. Open **التقييمات**
   (Assessments), then the 2026 baseline assessment. The table shows each control's status,
   answers, AI suggestion, confirmed level and target.
2. Open **3.2.4** (not started). The questions follow the maturity criteria: "is it performed"
   (level 1), "is there an owner" (level 2) and the four level 3 working criteria. Answer yes to
   the first two and no to the rest, then **حفظ الإجابات** (Save answers).
3. Optional: upload a supporting document under step 2 (PDF, Word, HTML, Markdown or text). It is
   split into passages and tagged to this control; the file itself isn't kept.
4. **اقتراح مستوى** (Suggest a level). The AI suggests level 2, with its reasoning, the result
   for each criterion, the gaps to level 3 and the passages it used. Nothing changes until an
   assessor confirms.
5. Under step 4, check the level, edit the rationale and gaps, and **تأكيد المستوى** (Confirm
   level). The control's live level changes and a maturity snapshot is written.
6. Segregation of duties: sign in as **saad.alghamdi** (Domain Owner for 3.3) and open **3.3.1**,
   which he owns. The wizard explains that he can't confirm a control he owns; the server
   refuses it too, unless a custom role grants `sod:override` and he gives a reason.

### Step 2: The heat map

1. Open **خريطة النضج** (Maturity heat map). Each control is coloured by its live level, with its
   target; domains show their average and the share of controls at target. The overall level is
   about 1.8 against a target of 3.
2. Filter by department or owner. Open **3.3.8** for the drill-down: assessed level, owner,
   latest rationale and gaps, the evidence-backed level and the snapshot history.

### Step 3: The advisor

1. Open **المستشار** (Advisor) and ask in Arabic, for example
   "كيف ندير الحوادث الكبرى في الضابط 3.3.8؟". The answer cites the practice notes; each [n]
   links to the passage, with its source and section. The badge says the answer is grounded in
   your knowledge base.
2. Ask something the knowledge base doesn't cover, for example "ما أفضل لغة برمجة؟". The answer
   is labelled as general guidance, not from your sources.
3. From any control in the wizard, **اعرض التطبيق الجيد** (Show what good looks like) gives the
   best-practice view: what a mature implementation looks like and the evidence auditors accept.
4. Conversations are private to the person who had them; the Tenant Admin sees usage and the
   log of AI calls (not the conversations) under Administration → AI settings.

### Step 4: Goals, the roadmap and quick wins

1. Sign in as the **PMO** (reem.alzahrani) and open **خرائط الطريق** (Roadmaps). Both goals are
   listed with their roadmap versions.
2. Open the approved level 3 roadmap: the approach, total effort, a timeline of the three phases
   with their gates and milestones, the work items with controls, target levels, effort,
   dependencies and evidence, and the quick wins on an impact and effort matrix (impact is the
   maturity gained, effort is in person-days).
3. To draft another version, choose **إعداد مسودة خارطة طريق** (Draft a roadmap) on a goal. A draft
   can be edited (titles, descriptions, effort) or have items removed before it is submitted;
   **إرسال للاعتماد** (Submit for approval) starts the flow. A newer submission withdraws an older
   one that is still waiting.
4. Sign in as the **CIO** (English). The dashboard says requests are waiting; **Approvals** shows
   the level 4 roadmap with the consultant's approval already recorded. Approve it with a comment.
   The roadmap becomes the goal's approved plan; an earlier approved version would be marked
   superseded.
5. The person who submitted a roadmap can't approve it, and one person can't approve two steps
   of the same request without an override reason and the `sod:override` permission.

### Step 5: Knowledge base and AI settings (Tenant Admin)

1. Sign in as the **Tenant Admin** and open **قاعدة المعرفة** (Knowledge base). Each source has a
   licence: public, licensed, summary only (only AI summaries are stored, never the original
   wording) or internal.
2. Open the practice notes and the Arabic document: three passages carry suggested control tags
   (3.3.8, 3.3.9, 3.4.9) waiting for confirmation. Edit a passage's tags, or confirm them all.
3. **إعدادات الذكاء الاصطناعي** (AI settings) shows the provider (mock), usage by feature this month,
   and the latest calls with their outcome, grounding and the human decision on each suggestion.
   Choosing Anthropic needs an acknowledgement that data leaves the deployment; names are
   replaced by placeholders before sending unless that is switched off.

## 9. Phase 1 script: foundation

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

1. Sign in as the **consultant**. She belongs to two organizations, so QuPetra asks which one.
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

## 10. More to show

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

## 11. Reset

`pnpm db:reset` drops the database, migrates and seeds again. It refuses to run when
`NODE_ENV=production`.
