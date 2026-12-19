# 0011. Approval requests snapshot their flow; a newer submission withdraws the older one

**Status:** accepted, Phase 2.

## Context

Roadmaps need approval by a consultant and then the CIO (PLAN 2.8), and later phases need the
same for risk acceptances, changes and evidence. Flows will be edited while requests are in
flight. Two versions of the same plan must never be approvable at once.

## Decision

- A flow is an ordered list of steps (`shared/approvals.ts`). Each step names the roles that
  may decide, optionally a permission, and whether one approval or `required` distinct
  approvals complete it. The decision logic is pure and unit-tested.
- A request copies its flow's steps when it is created. Editing the flow later changes only
  new requests.
- Segregation of duties: the requester can never decide on their own request; one person
  deciding two steps of the same request needs an override reason
  (`approval_repeat_approver`), which only roles holding `sod:override` may give. No system
  role holds it; a tenant grants it through a custom role.
- Submitting a subject cancels any pending request for that subject. Submitting a newer
  roadmap for a goal also returns the goal's other proposed roadmaps to draft and cancels
  their requests, so a goal has at most one roadmap awaiting approval. When one is approved,
  the goal's previously approved roadmap becomes `superseded`.
- Decisions are append-only for the app role.

## Consequences

- An approver always sees, and decides on, the steps that were in force when the request was
  made.
- Withdrawn requests stay visible as cancelled, with their decisions, in the history.
