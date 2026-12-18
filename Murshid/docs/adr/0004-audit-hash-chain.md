# 0004. Audit log written by the database, with a per-tenant hash chain

**Status:** accepted, Phase 1.

## Context

SAMA-regulated banks need a complete, tamper-evident record of who changed what. Audit writes
in application code get forgotten, and an append-only table alone doesn't show tampering by
someone with database access.

## Decision

- A row trigger, `app.audit_row()`, on every audited table records insert, update and delete
  with the actor, request ID, IP, user agent, changed fields, before/after values (with
  sensitive columns redacted per table) and the reason set by `withTenant(…, { reason })`.
  Updates that change nothing are skipped.
- Services record events that aren't row changes (sign-in, tenant switch, SSO registration,
  segregation-of-duties override) through `app.audit_event()`.
- Both go through `app._audit_insert()`, which takes a per-tenant advisory lock and stores
  `hash = sha256(previous hash ‖ row content)`. Triggers reject `UPDATE`, `DELETE` and
  `TRUNCATE` on the audit table.
- `app.audit_verify()` recomputes a tenant's chain. The worker runs it nightly for every active
  tenant and raises an `audit.chain_broken` outbox event on a break; the audit viewer shows
  the result live.

## Consequences

- Audit writes are serialised per tenant. A test with 12 concurrent writers keeps the chain
  intact; at much higher write rates the lock becomes the bottleneck, and the chain can be
  split per month.
- The chain shows tampering but can't prevent it by someone who controls the database server.
  Shipping chain heads to a separate store (or a WORM bucket) is the next step for production.
- Partitioning by month and per-tenant retention are deferred until there is real volume.
