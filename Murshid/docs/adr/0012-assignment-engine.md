# 0012. A deterministic assignment engine whose every decision is recorded with its scores

**Status:** accepted, Phase 3.

## Context

Roadmap tasks need an executor and a reviewer (PLAN 3.4). The PMO wants a recommendation it can
trust and explain to an auditor, and has to be able to set it aside, for instance when someone is
seconded or a team lead wants to develop a junior. A model choosing assignees would be hard to
explain and impossible to reproduce.

## Decision

- The engine (`core/assignment/engine.ts`) is pure and deterministic. It has no AI. The service
  loads the facts (permissions, skills, certifications, leave, open work, on-time record, earlier
  work on the control), and the engine ranks the candidates.
- **Hard filters** remove anyone who:
  - may not execute the task in its scope;
  - is the task's reviewer (segregation of duties);
  - is on leave during the task's window;
  - would pass the capacity cap with this task added (default 120 % of capacity over a
    four-week horizon).
- **Scoring:** each remaining person gets 0–100 from six weighted components: skill,
  certification, organisational fit, workload headroom, on-time record and continuity with the
  control. The default weights are 30/15/15/20/15/5.
  - Tenants change the weights in settings. Weights are relative, so they need not add up to 100.
  - The on-time rate starts from a prior of four tasks at 80 %, so one late task doesn't sink a
    newcomer.
  - Ties break on lower load, then better on-time record, then name, then id.
- **Explanations:** every candidate carries a breakdown (each component's value and the points it
  adds) and plain reasons such as `skill:incident_management:4/3`. The UI shows them.
- **Reviewer:** the engine suggests up to three reviewers from people who may approve the task's
  evidence. It leaves out the task's owner, the control's owner and anyone on leave. Domain
  owners come first, then whoever has the fewest reviews open.
- **Overrides:** choosing anyone other than the top recommendation is an override. It needs
  `task:assign_override` and a reason of at least 10 characters. Of the hard filters, only "on
  leave" and "over capacity" can be overridden. "No permission" and "is the reviewer" are
  absolute.
- **History:** every decision is written to `AssignmentDecision`:
  - the recommendation and the chosen person;
  - whether it was an override, and the reason;
  - a snapshot of the policy (weights, cap, horizon) and the ranked list.

  The table is append-only for the app role.
- **Team health** uses the same load index (open estimated hours ÷ capacity × horizon):
  - "Overloaded" means a load of 1 or more this week.
  - "Burnout risk" means a load of 1.2 or more in each of the last three weekly snapshots.
  - A worker job snapshots load nightly. The team page suggests moving work that hasn't started
    from an overloaded person to the best-ranked colleague with headroom.

## Consequences

- A decision can be replayed and explained months later from its stored snapshot, even after the
  weights change.
- The ranking is only as good as the skill and capacity profiles. Tenants have to keep them
  current (the seed fills them for Demo Bank).
- No learning from past overrides yet. If that comes later, it would adjust weights per tenant
  from the `AssignmentDecision` history, still reviewable by a person.
