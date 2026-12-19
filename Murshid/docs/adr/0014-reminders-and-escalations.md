# 0014. Reminders and escalations are planned rows, swept with SKIP LOCKED

**Status:** accepted, Phase 3.

## Context

Tasks need reminders before their due date and escalations after it (PLAN 3.5): the defaults are
7, 3 and 1 days before plus the due day, then owner → manager → PMO. Due dates move, workers
restart, and several workers may run at once. Nobody should get a reminder twice, or one for a
date that no longer applies.

## Decision

- **Reminders are rows.** When a task is created or its due date, owner, status or priority
  changes, `syncReminders` deletes the task's unsent reminders and plans new ones from the
  tenant's policy:
  - The policy sets offsets per priority. The seed uses `[14, 7, 3, 1, 0]` for critical tasks.
  - Reminders are scheduled at the tenant's notification hour, in its time zone.
  - A reminder that would fall on a weekend moves to the previous working day.
  - Sent reminders are kept as history.
- **Escalations:**
  - Escalation rules are ordered steps per priority. Each step has a number of days overdue and
    recipient kinds: `owner`, `reviewer`, `manager`, `group_lead` and `role:<key>`.
  - The default chain:
    - one day overdue: the owner and the reviewer;
    - three days: the owner's manager;
    - seven days: the PMO.
  - A step comes due at the notification hour on a working day. A step missed over a weekend
    fires on the next working day.
  - A fired step is a row, unique on (task, step, due date). Moving the due date starts the chain
    over.
  - The escalation table is append-only for the app role, so the trail on the task can't be
    edited. The only columns the app role may update are the acknowledgement (`acknowledged_at`,
    `acknowledged_by_id`).
- **Sweepers.** The worker sweeps every active tenant:
  - reminders every minute;
  - escalations every five minutes;
  - evidence expiry daily.

  Each sweep claims rows with `FOR UPDATE SKIP LOCKED` inside a tenant context, so concurrent
  workers split the work and RLS still applies.
- **Idempotency.**
  - A sweep writes the in-app notification and marks the reminder sent in the same transaction.
    If it crashes, both are undone together.
  - Email and Teams then go through the pipeline in ADR 0015, which sends each (notification,
    channel) pair once under an idempotency key.
- **Policy logic is pure** (`core/reminders/schedule.ts`) and unit-tested: planning, weekend
  shifting, past offsets dropped, and the choice of the steps that are due.

## Consequences

- Reminders and escalations show on the task page and in queries, for example "which escalations
  fired this week".
- The tenant can change policies while tasks are open. A changed reminder policy applies at each
  task's next change. A changed escalation rule applies at the next sweep.
- A minute's sweep interval is plenty for reminders sent at a set hour. Escalations are measured
  in days.
