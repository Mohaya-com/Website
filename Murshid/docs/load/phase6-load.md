# Phase 6 load test (k6)

PLAN 6.5: Demo Bank at **50,000 tasks and 100,000 ITSM records**, eight kinds of staff working at
once, and **every dashboard under 2 seconds at the 95th percentile**. The how-to is in
[README.md](README.md).

## Setup

- **Data:** the seeded Demo Bank, restored into `murshid_load` and grown with
  `pnpm load:amplify` in 19 seconds:

  | Records | Count |
  |---|---:|
  | Tasks | 50,000 (32,104 open, 17,588 done, 308 cancelled) |
  | Incidents | 86,000 (39 open, 1,785 resolved, the rest closed) |
  | Service requests | 12,000 |
  | Changes | 2,000 |
  | ITSM records | 100,000 |
  | SLA timers | 184,000 |
  | Staff (active memberships) | 241 |
  | Audit log entries for Demo Bank | 247,199 |

- **Load:** [`load/dashboards.js`](../../load/dashboards.js): 8 personas (CCO, PMO, CIO, service
  desk, change manager, task executor, internal auditor, problem manager), ramping to 50
  virtual users over a minute, holding for 3 minutes, then ramping down. Each virtual user opens
  one page, pauses 0.5–1.5 s, and opens the next. That is heavier than 50 people: a person reads a
  page for much longer than a second.
- **Server:** a production build (`next start`, one Node.js process), PostgreSQL 16 and Redis 7,
  all in one container with **4 vCPU and 15 GB RAM**. k6 v1.8.3 ran in the same container, so
  it took CPU from the server. The worker was stopped.

## Results

The target is met. The first run, on the code as Phase 5 left it, failed every latency
threshold. The tuning below brought dashboards from 3.6 s to 0.8 s at the 95th percentile on one
Node.js process.

| | Before tuning | After: 50 users, 1 process | 100 users, 1 process | 100 users, 2 processes |
|---|---:|---:|---:|---:|
| Dashboards, p95 (target 2 s) | 3.58 s ✗ | **0.81 s** ✓ | 2.74 s ✗ | **1.50 s** ✓ |
| Other pages, p95 (target 2 s) | 5.63 s ✗ | **0.58 s** ✓ | 2.02 s ✗ | **1.10 s** ✓ |
| API, p95 (target 1 s) | 1.91 s ✗ | **0.35 s** ✓ | 1.38 s ✗ | **0.71 s** ✓ |
| Failed requests | 0.00% | 0.01%¹ | 0.00% | 0.00% |
| Checks passed | 98.93%² | 100% | 100% | 100% |
| Requests | 4,505 | 10,025 | 7,904 | 11,474 |
| Requests a second | 16.4 | 30.4 | 36.8 | 53.1 |

The 100-user runs held the peak for 2 minutes rather than 3. The two-process run started a second
`next start` on port 3101 against the same database, with k6 splitting the virtual users between
the two (`BASE_URLS`). Both processes still shared the same 4 vCPU with PostgreSQL and k6.

1. A sign-in that the rate limiter refused during setup (429). The script waits and retries.
2. A script error, not the app: the change-manager persona opened the KPI page, which that role
   may not see, and was sent to `/forbidden`. The script now opens the releases page instead.

### Per page, 50 users, one process

The slowest pages before tuning, from a shorter run on the same code (one-minute hold):

| Page | Before, p95 | After, p95 |
|---|---:|---:|
| `/evidence` | 8,055 ms | 581 ms |
| `/my-work` | 4,545 ms | 576 ms |
| `/dashboard` | 4,408 ms | 936 ms |
| `/team` | 4,213 ms | 893 ms |
| `/admin/audit` | 4,008 ms | 548 ms |
| `/reports` | 3,484 ms | 775 ms |
| `/maturity` | 3,336 ms | 667 ms |
| `/itsm/incidents` | 3,203 ms | 557 ms |
| `/api/v1/me` | 1,976 ms | 351 ms |

Every page after tuning (`node load/by-page.mjs`):

| Page | Kind | Requests | p50 | p95 | Max |
|---|---|---:|---:|---:|---:|
| `/dashboard` | dashboard | 607 | 579 ms | 936 ms | 1,114 ms |
| `/team` | dashboard | 185 | 652 ms | 893 ms | 995 ms |
| `/reports` | dashboard | 731 | 513 ms | 775 ms | 964 ms |
| `/tasks?view=gantt` | page | 185 | 412 ms | 681 ms | 825 ms |
| `/maturity` | dashboard | 533 | 380 ms | 667 ms | 837 ms |
| `/itsm` | dashboard | 398 | 365 ms | 624 ms | 847 ms |
| `/tasks?view=list` | page | 185 | 395 ms | 621 ms | 749 ms |
| `/tasks?view=calendar` | page | 308 | 359 ms | 603 ms | 852 ms |
| `/itsm/incidents?status=open` | page | 201 | 305 ms | 599 ms | 692 ms |
| `/tasks` | page | 185 | 370 ms | 593 ms | 707 ms |
| `/roadmaps` | page | 185 | 310 ms | 592 ms | 786 ms |
| `/itsm/requests` | page | 201 | 313 ms | 588 ms | 703 ms |
| `/itsm/cab` | page | 255 | 328 ms | 584 ms | 674 ms |
| `/itsm/portal` | page | 248 | 357 ms | 583 ms | 712 ms |
| `/evidence` | page | 557 | 343 ms | 581 ms | 865 ms |
| `/itsm/sla` | dashboard | 197 | 342 ms | 578 ms | 686 ms |
| `/my-work` | page | 449 | 303 ms | 576 ms | 708 ms |
| `/tasks?scope=mine` | page | 248 | 320 ms | 571 ms | 734 ms |
| `/itsm/problems` | page | 308 | 318 ms | 566 ms | 851 ms |
| `/itsm/releases` | page | 255 | 319 ms | 563 ms | 652 ms |
| `/itsm/incidents` | page | 201 | 323 ms | 557 ms | 823 ms |
| `/benchmark` | dashboard | 225 | 297 ms | 553 ms | 770 ms |
| `/admin/audit` | page | 309 | 287 ms | 548 ms | 675 ms |
| `/itsm/calendar` | page | 255 | 274 ms | 541 ms | 669 ms |
| `/approvals` | page | 225 | 253 ms | 529 ms | 635 ms |
| `/itsm/kpis` | dashboard | 197 | 286 ms | 522 ms | 752 ms |
| `/itsm/changes` | page | 255 | 280 ms | 493 ms | 807 ms |
| `/api/v1/me` | api | 1,928 | 169 ms | 351 ms | 515 ms |

## What the test found, and the fixes

Each finding came from the per-page table, then `pg_stat_statements` and a CPU profile of the
page. In order of effect:

1. **Every page sent the whole message catalogue.** The root layout passed all of `ar.json` or
   `en.json` (about 90 KB of JSON) to the browser, and it travelled twice: in the HTML and in the
   React payload. The browser now gets only the namespaces that client components read
   (`CLIENT_MESSAGE_NAMESPACES` in `apps/web/lib/client-messages.ts`). A test walks the client
   module graph and fails when a client component reads a namespace that isn't listed.
2. **The audit log re-hashed the whole chain on every view.** At 247,000 entries that took 1.4 s
   a view. The nightly job now records a checkpoint (`app.audit_checkpoint`): the last entry it
   verified and that entry's hash. The page re-hashes only the entries after the checkpoint and
   confirms the checkpoint entry still carries the recorded hash, so a rewritten chain or deleted
   newest entries are still reported. "Check the whole chain now" runs the full check on demand.
   The tamper tests in `packages/db/src/audit.int.test.ts` cover both cases.
3. **Enum filters under row-level security read whole tables.** Finding 39 open incidents among
   86,000 took 51 ms instead of 0.1 ms. The fix is described in the README under "Enum filters
   and row-level security".
4. **Prisma `distinct` fetched every row.** The audit log's filter lists (actions, actors) loaded
   all 248,000 rows into Node to de-duplicate them: 201 ms. A loose index scan in SQL takes
   0.6 ms.
5. **Team health loaded every finished task.** The assignment engine's `loadWorkforce` read each
   person's whole history to compute on-time rates and experience. It now asks PostgreSQL for the
   counts. Team health went from 580 ms to 184 ms for one request.
6. **The evidence list ran one query per record** for its links. It now runs three queries for the
   whole page (`linksOfMany`).
7. **The SLA report and the monthly digest counted in Node.** Both read every timer or task of the
   month. They are SQL aggregates now. The SLA report went from 150–210 ms to 40–65 ms, with the
   same totals and rows on three months of load data.
8. **Indexes.** New: `sla_timer(record_id)` and `task(tenant_id, created_at)`. The new
   `task(tenant_id, status, completed_at)` replaces `task(tenant_id, status)`.
9. **Lists rendered whole tables.** The task board, list and Gantt now show 200 rows and say when
   they cut the list. Team health shows the 50 most loaded people, with a link to everyone.

One request at a time, warm, no other load:

| Page | Before | After |
|---|---:|---:|
| `/admin/audit` | 1,410 ms | 30 ms |
| `/team` | 580 ms | 175 ms |
| `/dashboard` | 170 ms | 55 ms |
| `/evidence` | 150 ms | 38 ms |

Page size (HTML with the React payload, uncompressed):

| Page | Before | After |
|---|---:|---:|
| `/tasks?view=list` | 1,471 KB | 611 KB |
| `/tasks` (board) | 1,325 KB | 556 KB |
| `/tasks?view=gantt` | 1,102 KB | 469 KB |
| `/team` | 1,033 KB | 315 KB |
| `/approvals` | 181 KB | 104 KB |

Database time for one pass over every persona page (35 page views, summed from
`pg_stat_statements`) fell from **2,829 ms to 552 ms**. The heaviest statement left is the SLA
report's monthly aggregate, at about 32 ms.

## Where the time goes now

Node.js CPU is the limit, not PostgreSQL. A CPU profile taken under load during tuning put
**about 36 ms of CPU behind each request**:

| Share | Where |
|---:|---|
| about 28% | Prisma's client (building queries, reading results) |
| about 27% | Next.js server rendering |
| about 18% | Murshid's own code |
| about 17% | Garbage collection |
| about 9% | Node.js internals |

One Node.js process therefore serves about 30–35 requests a second on this machine. At 50
virtual users it ran at 30 requests a second with room to spare. At 100 it was saturated:
requests queued and every threshold failed. A second process on the same machine brought 100
users back under the thresholds, while sharing four cores with PostgreSQL and k6.

## The worker at this volume

The worker was stopped during the test. Afterwards each of its per-tenant jobs ran twice against
the load database. The first run catches up after the amplifier, and the second is the steady
state:

| Job | Runs | First run | Second run |
|---|---|---:|---:|
| Reminders | every minute | 138 ms | 1 ms |
| Escalations | every 5 minutes | 3,970 ms (1,500 escalated) | 194 ms |
| SLA clocks | every minute | 502 ms (50 breaches) | 111 ms |
| ITSM close (resolved incidents, fulfilled requests) | hourly | 302 ms (200 closed) | 314 ms (200 closed) |
| Daily rollup | every 15 minutes | 189 ms | 201 ms |
| Workload snapshot | nightly | 226 ms | 219 ms |
| ITSM KPIs | nightly | 176 ms | 163 ms |
| Full audit-chain check, all tenants (249,000 entries) | nightly | 1,388 ms | 1,387 ms |

Every job finishes far inside its interval. The close sweep takes 200 records a run, so the
amplifier's backlog of resolved incidents clears over a few hours. A bank's real hourly volume
is far below 200.

## Conclusions

- **Murshid meets the Phase 6 target** at 50,000 tasks and 100,000 ITSM records: dashboards at
  0.81 s and pages at 0.58 s at the 95th percentile, with 50 virtual users on one process.
- **Virtual users aren't people.** Each virtual user opens a page every 1.6 seconds. A person
  reading a dashboard or working a ticket opens one every 20–30 seconds or more. At about 30
  requests a second, one process serves several hundred people working at the same moment.
- **Scale out, not up.** Server rendering keeps one core busy per process. Run at least two web
  replicas (also for availability), let the autoscaler add more on CPU, and give PostgreSQL its
  own machine. The sizing guide ([docs/ops/SIZING.md](../ops/SIZING.md)) turns these numbers into deployments.
- **PostgreSQL needs one superuser step** per database: the leakproof enum setting. Without it,
  Murshid is still correct but slower on large tables.
- **Not covered:** writes under load. This test, like the Phase 4 smoke test, only reads pages. The
  integration and end-to-end tests check that writes are correct, not how fast they are with many
  people writing at once. A write-heavy scenario (a service desk opening and resolving incidents)
  is the next load test to add.
