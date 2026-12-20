# 0024. The what-if simulator reuses the maturity engine on an in-memory copy and writes nothing

**Status:** accepted, Phase 5.

## Context

PLAN 5.6 asks two questions: "If we complete these tasks, what is our maturity?" and "If team X
slips two months, do we hit the deadline?". The answers are only credible if they come from the
same rules the dashboards and the heat map use. A simulator that saved hypothetical state, even
temporarily, could leak into reports.

## Decision

- **Same engine, copied state.** A simulation loads today's controls, evidence, tasks, dependencies
  and the roadmap's milestones into memory. It then calls the maturity engine's own functions
  (criteria levels, the evidence-change mode and the tenant's aggregation method). Nothing is
  written and nothing is audited. It needs `report:read`.
- **Completion.** Choosing tasks counts the criteria their required evidence names, on their own
  control, as met. The result shows the framework, domain and control levels before and after.
  Tasks that name no criteria are reported as not changing maturity.
- **Slip.**
  - The team's open tasks move by calendar months, clamped to the month's end. Overdue tasks move
    from today, since open work can't finish in the past.
  - Dependents (finish-to-start) move only by the delay their slack can't absorb, and done or
    cancelled tasks never move.
  - The result lists the moved tasks with the cause, the milestones that become late, whether the
    last task still finishes by the deadline, and the maturity expected at the deadline.
- **Cross-impact map.** Open tasks are ranked by how many frameworks their control serves through
  `ControlMapping`. Until a second full framework is imported and mapped, the page explains why it
  is empty rather than inventing mappings.

## Consequences

- A change to the maturity rules changes the dashboards and the simulator together.
- A slip doesn't model capacity: if a team slips, its other work isn't re-planned around it. The
  result says these are projections from today's data.
- Every simulation loads the framework's state afresh. It runs on request and isn't cached, so it
  always reflects the latest work.
