# Murshid demo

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

The same steps run automatically in `e2e/phase1.spec.ts`, `e2e/phase2.spec.ts` and
`e2e/phase3.spec.ts` (`pnpm e2e`). The Phase 3 tests make their own tasks, so the seeded demo task
below stays as it is for you.

**AI in this demo.** Demo tenants use Murshid's built-in **mock** AI provider: deterministic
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
- If `SEED_TOTP_SECRET` is set, the Tenant Admins and the platform admin have two-step
  verification switched on. The seed prints an `otpauth://` link for an authenticator app, or run
  `pnpm demo:totp` to print the current code.

## 2. Accounts

| Who | Email | Roles | UI language |
|---|---|---|---|
| Tenant Admin | `fahad.alqahtani@demobank.example` | Tenant Admin; Domain Owner for ITGF 3.1 and 3.2 | Arabic |
| CIO | `abdullah.alharbi@demobank.example` | CIO: second roadmap approver | English (saved on the profile) |
| PMO | `reem.alzahrani@demobank.example` | Transformation Office / PMO: goals and roadmaps | Arabic |
| Domain Owner 3.3 | `saad.alghamdi@demobank.example` | Domain Owner for ITGF 3.3; owns 3.3.1 and 3.3.6 | Arabic |
| Executor | `lama.alsubaie@demobank.example` | IT Governance Specialist: Control Owner (3.1.1, 3.1.2) and Task Executor | Arabic |
| Chief Internal Auditor | `hessa.aldawsari@demobank.example` | Internal Auditor | Arabic |
| External consultant | `layla.consultant@advisory.example` | External Consultant in both tenants: lead assessor, first roadmap approver | Arabic |
| Platform admin | `platform.admin@murshid.example` | Platform administrator (no tenant) | English |
| Others | 40 Demo Bank staff, for example `omar.alshehri` (Change Manager), `hind.alrashid` (Problem Manager), `mona.alhajri` (Service Desk), `noura.alshammari` (CRO), `reem.alzahrani` (PMO) | | |

Administration → Users lists everyone, with their department, roles and two-step status.

## 3. Phase 3 script: execute and prove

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

## 4. Phase 2 script: assess and plan

What the seed adds to Demo Bank:

- **Knowledge base.** One source, "Murshid practice notes (demo)": two short documents (English
  and Arabic) of Murshid's own practice notes. They say at the top that they are not SAMA text.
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

## 5. Phase 1 script: foundation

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

## 6. More to show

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

## 7. Reset

`pnpm db:reset` drops the database, migrates and seeds again. It refuses to run when
`NODE_ENV=production`.
