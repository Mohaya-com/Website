# 0015. Notifications: in-app rows first, then planned deliveries per channel

**Status:** accepted, Phase 3.

## Context

People need to hear about assignments, reviews, mentions, reminders and escalations (PLAN 3.7):
in the app, by email, and later in Microsoft Teams. They need quiet hours and per-type choices.
Sending must survive crashes without double sends, and a web request must not wait on SMTP.

## Decision

- **In-app first, in the same transaction.** `notify(tx, …)` writes the in-app notification rows
  and a `notifications.created` outbox event in the caller's transaction. A rolled-back action
  notifies no one.
- **Deliveries are planned by the worker.**
  - The outbox relay hands the event to the worker. `scheduleDeliveries` reads each person's
    preferences and writes one `NotificationDelivery` per external channel.
  - Each delivery has a `notBefore` time: now, or the end of the person's quiet hours in the
    tenant's time zone.
  - Each delivery has the idempotency key `n:<notification>:<channel>`.
  - `sendDueDeliveries` claims due rows with `SKIP LOCKED` and sends them.
  - It retries failures with exponential backoff, from 2 minutes up to an hour. After five
    attempts the delivery is marked failed.
- **Channels:**
  - Email goes through SMTP (nodemailer). Mailpit captures it in development. With `SMTP_HOST`
    empty, deliveries are recorded as skipped.
  - Templates are bilingual, with an RTL layout in the recipient's language and an ICS attachment
    for due dates (`packages/integrations/src/ics.ts`).
  - Teams is a stub adapter (`TEAMS_MODE=stub`). It logs the recipient, title and link it would
    post, and the delivery is recorded. A real connector needs the bank's Microsoft 365 tenant
    and an app registration.
- **Live updates.** After planning, the worker publishes on Redis (`murshid:live:<membership>`).
  Each web process subscribes once and streams to the browser over server-sent events. The bell
  and the notification centre update without polling.
- **Digests.**
  - The weekly digest is sent once per person, on the tenant's first working day from its
    notification hour. It uses the idempotency key `digest:<person>:<week>`.
  - "Send me my digest now" in notification settings sends one at once for demos and checks.
  - The executive summary is a dashboard panel for roles holding `report:read`. It covers the
    week across the organization: open, overdue and escalated work, evidence awaiting review, and
    maturity movement.
- **The seed doesn't email its history.** The demo seed marks its own outbox events processed, so
  starting the worker doesn't send hundreds of emails about seeded activity.

## Consequences

- A crash between sending and marking a delivery sent is the only window for a duplicate, and
  the idempotency key closes it for SMTP retries that Murshid controls.
- Email arrives within a minute of the action, which is fine for work notifications.
- Adding a channel (SMS, a real Teams connector) means an adapter in `core/channels` and a value
  in `EXTERNAL_CHANNELS`. Preferences and planning stay as they are.
