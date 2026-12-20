# 0017. SLA clocks count business minutes in pure functions, and predict breaches with two explainable rules

**Status:** accepted, Phase 4.

## Context

Banks in the Kingdom work Sunday to Thursday, with public holidays that move every year. An SLA
that says "P3 resolved in 3 business days" must count only those hours. It must pause while the
desk waits on the caller or a vendor, and carry on when an incident is reopened. Supervisors
also want a warning before a breach, and they want to know why the warning came (PLAN 4.1).

## Decision

- **Calendars.** A business calendar is a tenant row: time zone, working days, hours and
  holidays. `packages/shared/src/business-time.ts` does the arithmetic (`addBusinessMinutes`,
  `businessMinutesBetween`) in the calendar's time zone, so daylight saving elsewhere never
  shifts a Riyadh clock.
- **Timers.** Each record has one timer row per clock (response, resolution), copied from the
  matching policy when the record is created. `packages/shared/src/sla.ts` is a set of pure
  functions: start, pause, resume, stop, reopen. Each one takes a timer and returns the next. The
  service loads a timer, applies one and writes it back in the record's transaction, so a status
  change and its clock can't disagree.
  - Pauses are kept as closed business minutes plus an open `pausedAt`. The projected breach time
    is recalculated on every resume.
  - A reopened timer counts the time it was stopped as a pause. The clock picks up where it was,
    and a breach that already happened stays a breach.
- **At risk.** A running timer is at risk for one of two reasons, and the reason is stored:
  - **threshold:** it has used a share of its target (75% by default; a tenant setting);
  - **history:** among similar past records still open at this point, the 80th percentile
    finished after the target. The rule needs a minimum sample size, so a new tenant gets only
    the threshold rule.
- **Sweep.** The worker re-evaluates running timers every minute (`sweepSla`, `SKIP LOCKED`). It
  marks each timer at risk and breached at most once, writes an activity entry and notifies the
  assignee and the group's leads.
- **Defaults.** Every new tenant gets the default calendar and policies (`ensureSlaDefaults`) in the
  same transaction that creates it. A tenant that edits them owns its copy.

## Consequences

- The maths has unit tests (weekends, holidays, pauses across nights, reopen, time zones) without a
  database.
- Breach prediction is deliberately simple. It can be explained to an auditor in one sentence, and
  a model can replace it later behind the same `riskReason` signature.
- A record's clocks follow the policy in force when they started. Editing a policy doesn't move
  existing deadlines.
