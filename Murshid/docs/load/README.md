# Load testing

How to measure Murshid at a large bank's volumes (PLAN 6.5). The target is Demo Bank grown to
**50,000 tasks and 100,000 ITSM records**, with **every dashboard under 2 seconds at the 95th
percentile** while eight kinds of staff use the app at once. Results go in this folder:

- [phase6-load.md](phase6-load.md): the Phase 6 run, the tuning it led to, and the numbers
  before and after.
- [phase4-smoke.md](phase4-smoke.md): the Phase 4 smoke run on the plain seed.

## What you need

- A seeded Murshid (`pnpm db:reset`), a production build (`pnpm build`), PostgreSQL 16 and Redis 7.
- `DATABASE_ADMIN_URL` in `.env`: a superuser connection. The restore creates a database and runs
  the one-time settings that `pnpm db:bootstrap` runs (see "Enum filters" below).
- k6. Its GitHub releases may be blocked; it builds through the Go module proxy:
  `GOBIN=$PWD/.bin go install go.k6.io/k6@latest`, then use `.bin/k6`.
- The demo password (`SEED_PASSWORD` in `.env`).

Never run this against a database that holds real data. The amplifier refuses any database whose
name doesn't contain `load` or `perf`.

## 1. Copy the demo data into a load database

```bash
pnpm backup backups/load-base                                    # a consistent copy of the seeded database
pnpm restore backups/load-base --database murshid_load --replace  # checked restore into murshid_load
```

`pnpm restore` checks the archive hashes, the row counts, every audit chain and every evidence
file before it reports success (docs/ops/BACKUP-RESTORE.md).

## 2. Grow Demo Bank

```bash
DATABASE_OWNER_URL=postgresql://murshid_owner:…@localhost:5432/murshid_load pnpm load:amplify
```

Defaults: 50,000 tasks, 86,000 incidents, 12,000 service requests and 2,000 changes (100,000 ITSM
records), and 200 extra staff (`load.member.NNNN@demobank.example`, task executors). Change them
with `--tasks`, `--incidents`, `--requests`, `--changes` and `--members`. It takes about 20
seconds on 4 vCPU.

The amplifier copies Demo Bank's own records, so the mix of statuses, priorities, controls and
SLA policies stays realistic:

- tasks are spread over the load staff, with dates moved by up to six months either way;
- incidents and requests go back up to two years, and copies older than the seed's own are
  closed, so the open queues stay the size a service desk works with;
- each ITSM copy gets its SLA timers;
- only closed changes are copied.

At the end it refreshes the statistics (`ANALYZE`), rebuilds today's dashboard rollup and runs the
nightly full audit-chain check, as the worker would.

## 3. Start the app against the load database

```bash
pkill -f next-server
DATABASE_URL=…/murshid_load DATABASE_OWNER_URL=…/murshid_load DATABASE_PLATFORM_URL=…/murshid_load \
  pnpm start:web
```

Use the same three connection strings as `.env`, with the database name changed. Leave the
worker stopped, so the numbers measure the pages alone.

## 4. Run k6

```bash
SEED_PASSWORD=… k6 run --no-usage-report --out json=load-results.json load/dashboards.js
node load/by-page.mjs load-results.json     # per-page p50/p95/max as a Markdown table
```

[`load/dashboards.js`](../../load/dashboards.js) ramps to `PEAK` virtual users (default 50) over a
minute, holds for `HOLD` (default 3m), then ramps down. Each virtual user is one of eight Demo
Bank personas clicking through their own pages with a pause of `THINK` seconds (default 1, varied
by ±50%) between them:

| Persona | Pages |
|---|---|
| Chief compliance officer | dashboard, reports, maturity, benchmark, approvals |
| PMO | dashboard, task board, list and Gantt, team health, roadmaps |
| CIO | dashboard, ITSM overview, KPIs, SLA report, reports |
| Service desk | incident queue (all and open), requests, my work, ITSM overview |
| Change manager | changes, CAB, change calendar, releases |
| Task executor | my work, my tasks, evidence, self-service portal |
| Internal auditor | audit log, reports, evidence |
| Problem manager | problems, maturity, task calendar |

Thresholds: dashboards and pages p95 under 2 s, the API under 1 s, under 1% failed requests,
and over 99% of checks passing. A check fails when a page answers with anything but 200, when the
persona ends up anywhere but the page they asked for (sign-in, `/forbidden`), or when the page
shows a missing message.

Sign-in is rate limited (10 a minute per address), so `setup()` signs each persona in once and
the virtual users share those eight sessions. If you sign in by hand just before a run, setup
waits out the limit.

To measure more than one web process, start each one (`next start --port 3101` from `apps/web`,
with the same environment) and list them in `BASE_URLS`. The virtual users are split between
them:

```bash
BASE_URLS=http://localhost:3100,http://localhost:3101 PEAK=100 HOLD=2m SEED_PASSWORD=… \
  k6 run --no-usage-report --out json=load-results.json load/dashboards.js
```

## Reading the numbers

- Run the test on a machine sized like production, or note the difference. The Phase 6 run used
  one 4 vCPU container for the app, PostgreSQL and k6 together, so k6 competes with the server.
- One `next start` is one Node.js process, and server rendering is CPU work on one core. Past a
  few dozen requests a second, run more web replicas (the Helm chart's autoscaler does), rather
  than a bigger machine.
- To see which queries a page runs, enable `pg_stat_statements` (`shared_preload_libraries`),
  reset it, load the page once and list the statements by total time.

## Enum filters and row-level security

Every tenant table has row-level security. Under it, PostgreSQL lets a query's own conditions
narrow an index scan only when their operators are *leakproof*, and it ships enum equality
unmarked. Without the fix, every `status = …` filter read the tenant's whole table: 51 ms instead
of 0.1 ms to find 39 open incidents among 86,000. `pnpm db:bootstrap` and `pnpm restore` mark
`enum_eq` and `enum_ne` leakproof in each database (`LEAKPROOF_ENUMS` in
`packages/db/src/bootstrap.ts`). This needs a superuser. On a managed PostgreSQL that has none,
Murshid still works correctly, only slower on large tables. `rls.int.test.ts` checks the setting
and the plan.
