# 0018. Changes are approved only by recorded CAB votes, with security review first and freezes checked at scheduling

**Status:** accepted, Phase 4.

## Context

ITGF expects every normal change to be assessed, approved by an authorized body, and traceable to
that approval. The person asking for a change must not approve it. Security-relevant changes need a
security opinion before the board decides. Freeze periods (period end, DR tests) must stop risky
work without blocking emergencies (PLAN 4.4).

## Decision

- **No approval by status.** A change reaches `approved` only through `decideChange` votes. The
  state machine refuses a manual move to `approved`.
  - A normal change needs two CAB approvals, or three when its risk is critical.
  - An emergency change needs one emergency-CAB approval.
  - A standard change is pre-approved by its template.
  - Any rejection rejects; abstentions count for nothing (`cabApprovalsNeeded`, `cabOutcome`).
- **Who votes.** Members of the tenant's CAB group (ECAB for emergencies) vote, each vote with the
  meeting it was cast in. `enforceSod` (`change_requester_approver`) stops the requester from
  voting on, or security-reviewing, their own change, and the refusal is audited.
- **Risk.** Risk comes from a seven-question questionnaire scored in `packages/shared/src/itsm.ts`.
  A normal or emergency change can't be submitted until every question is answered and the
  implementation, test and rollback plans are written.
- **Security review.** A change that touches a security-relevant CI, or whose risk is above low,
  requires a review by the security group before the CAB decides. Its outcome is recorded on the
  change.
- **Freezes and conflicts.** Conflicts (overlapping changes on the same CIs, freeze windows) are
  detected at submission and stored on the change, so the change manager and the CAB see them.
  Scheduling into a freeze is refused, unless the change is an emergency and the freeze allows
  emergencies.
- **Meetings.** A CAB meeting has an agenda of changes, attendees, votes and minutes. Minutes are
  published after the meeting, and the agenda of a held or cancelled meeting is fixed.

## Consequences

- The evidence for ITGF change controls is the vote rows and published minutes themselves, not a
  status someone set.
- A CAB with only one active member can't approve normal changes. That is intentional, and the seed
  keeps three voters.
- Standard changes skip the CAB, so templates are where risk is controlled. Templates are limited
  to low risk and to the CI classes they list.
