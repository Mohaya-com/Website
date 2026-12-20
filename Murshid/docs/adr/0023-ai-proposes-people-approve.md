# 0023. In the studio, the inspection and the regulatory watch, AI proposes and people decide

**Status:** accepted, Phase 5.

## Context

Three Phase 5 features lean on AI:

- tailoring a template to the bank (PLAN 5.4);
- playing a SAMA inspector (5.5);
- reading a circular for its impact (5.8).

Each produces text or work items that a bank could mistake for an authority's view. An
inspection score that changes when the same answers are scored again would also be useless as a
readiness measure.

## Decision

- **Template tailoring.**
  - The AI fills placeholders from the tenant's own data (name, departments, support groups, size,
    SLA targets). The result is saved as a new document version marked as an AI suggestion.
  - The owner can edit every field, and each save is a new version.
  - A document is approved by a holder of `document:approve` who didn't submit it, and published
    after approval.
  - Templates and documents state that they are the bank's own text, not SAMA's.
- **Mock inspection.**
  - The AI picks the requests (evidence requests and questions) for the controls most at risk in
    the scope.
  - A fixed rubric (`inspection/rubric.ts`) scores each answer from 0 to 3. Current approved
    evidence scores 3, and a written answer alone scores at most 2.
  - Readiness weighs the answers 70% and the controls' maturity against target 30%: ready from 80%,
    partially ready from 50%.
  - The AI only writes the findings around the scores and can't change them.
  - Every screen and export says the inspector is simulated and the result isn't a SAMA
    assessment.
- **Regulatory watch.**
  - Murshid doesn't fetch circulars. The bank registers each update in its own words, and its text
    stays working text until it quotes the published wording.
  - The AI proposes affected controls, from the references it is given, each with one to three
    tasks. A compliance officer accepts or rejects each proposal.
- **Work is created only by approval.**
  - Inspection gaps chosen for action, and accepted regulatory impacts, go through an approval
    flow: leadership (CIO or CRO/CCO) for inspections, CRO/CCO with `regulatory:approve` for
    regulatory impact.
  - The requester can't approve their own request.
  - The tasks are inserted in the approval's transaction, attributed to the approval, with due
    dates never after the update's effective date. A rejection creates nothing, and the update can
    be analysed again.

## Consequences

- The same inspection answers always give the same score, and the rubric is unit-tested. A
  better model writes better findings but doesn't change the result.
- The mock provider can demonstrate all three features without a key. It writes Arabic dates in
  words, because a hyphenated ISO date in Arabic text reads back to front. Where the bank's
  control titles are pending, the mock matches circular topics by domain.
- A circular registered without a framework is analysed against every loaded framework, which
  can give broad proposals. The accept-or-reject step is the control.
