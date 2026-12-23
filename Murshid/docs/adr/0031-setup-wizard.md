# 0031. A setup wizard for a bank's first day, with a derived document checklist and rule-based recommendations

**Status:** accepted, after Phase 6.

## Context

A new tenant arrived at an empty dashboard. The Tenant Admin had to find the frameworks, the
groups, the evidence pages and the task form on their own, and nothing said which documents
the bank should already hold. QUPETra asked for a wizard: choose the frameworks (ITGF, CSF, BCM and
the others) and their versions, choose the teams and owners, upload the documents all at once or
section by section, see what is missing, record what is kept elsewhere, and give the rest to a
team or a person, then land on the home page. Later it asked for recommendations on every step,
and for guidance on what each domain, subdomain and control needs when documents are uploaded.

## Decision

- **Who and when.** Only a Tenant Admin runs the wizard, through a new `setup:run` permission
  that only `tenant_admin` holds. `settings.setup` on the tenant records the status (`pending`,
  `in_progress`, `completed`), the framework codes, a version per code when one was picked, and
  the furthest step reached. A tenant that existed before the wizard parses as `completed`. A
  tenant made by `provision()` starts `pending`. The dashboard sends a pending admin to `/setup`.
  «Continue later» sets a session cookie, `TIRYAQ_SETUP_LATER`, holding the tenant id, so the
  dashboard opens for the rest of that session. The wizard stays under Administration.
- **Codes, not ids.** Choices are keyed by framework and domain code (`domain_responsibility`,
  `document_exemption`), so they survive a new version of a pack. A version other than the newest
  is pinned in `settings.setup.versions`. Otherwise the newest version that isn't retired is used,
  so an imported version is followed without asking. Evidence stays linked to the controls of the
  version it was uploaded for.
- **The checklist is derived, never stored.** For each leaf control of the chosen versions, the
  required document types are the union of `evidenceTypes` over the maturity criteria from level 1
  to the tenant's default target that apply to the control. An item's state comes, in this order
  of precedence, from the following, with no checklist table to keep in step:
  - evidence with a `document_type` linked to the control (approved, then submitted, then draft);
  - an exemption;
  - an open task whose required evidence names the type.

  `evidence.document_type` is a new nullable column, and evidence uploaded against a wizard task's
  item inherits it. Each item also carries the criteria that ask for it.
- **The admin's explicit decisions, audited.** The Tenant Admin doesn't hold `evidence:submit` or
  `task:create`. The wizard therefore calls the services with `authorizedBy: "setup"`, as the
  approvals module does with `"approval"`, behind its own `setup:run` check:
  - `createEvidence` submits each upload for review, so the evidence goes through the usual
    reviewer;
  - `insertTask` creates one task per control for the chosen team, person and due date;
  - `setup.frameworks`, `setup.tasks_created` and `setup.completed` are audit events.

  Nothing is approved automatically.
- **AI proposes, rules fall back.** A bulk upload is classified by the `setup.classify` prompt
  (control code, document type, confidence, reason). The output is validated against the
  tenant's controls and types. The mock provider, and the fallback when the model is unavailable,
  use the same rules: the code in the file name, title words in the text, and patterns for the
  type. A mock answer is labelled «from the file name and text», not «suggested by a model». The
  admin confirms or corrects every row before it is saved.
- **Recommendations are fixed rules over the wizard's state** (`core/onboarding/advice.ts`). Each
  one is a message key with values: the most missing document type, the least ready domain,
  domains without an owner, one person owning most domains, a high share of «does not apply»
  (above 20 %), tasks with no person, drafts and documents under review, and stub frameworks. No
  model, and no regulatory wording. The panel says so.
- **Guidance on documents** has three parts, in the pack's own hierarchy:
  - **Per domain:** what is needed and missing.
  - **Per subdomain:** the control a leaf control sits under, when the pack nests controls. ITGF's
    current pack doesn't.
  - **Per control and document:** the maturity criteria the document counts towards, quoted from
    the pack with their text status, and how many of the control's requirements still wait for
    the official text. Then QUPETra's general guidance on a good document of that type (a policy,
    a procedure, a KPI report…), labelled «QUPETra's general guidance, not official text».

  Stub frameworks such as CSF and BCM show that they wait for their official text. Their content
  is never invented.

## Consequences

- The wizard adds two tenant tables with row-level security and the audit trigger, a nullable
  column on `evidence`, and keys in `settings`, so the previous release runs on the new schema.
- Demo Bank is seeded as set up. Sample Finance is seeded `pending`, so its admin
  (`admin@sample-finance.example`) shows the wizard. `e2e/setup.spec.ts` finishes it, so the spec
  needs a fresh seed to run again.
- Changing the target maturity level or a pack's criteria changes the checklist at once. Nothing
  has to be migrated.
- A new recommendation needs a key in `ADVICE_KEYS`, a message in both languages and a unit test in
  `advice.test.ts`.
