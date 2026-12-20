# Phase 4 smoke run (k6)

A first look at the ITSM pages under light concurrency (PLAN 4.11). This is not a load test:
Phase 6.5 runs k6 at 50,000 tasks and 100,000 ITSM records, with tuning and a written report.

## Setup

- **Script:** [`load/itsm-smoke.js`](../../load/itsm-smoke.js).
- **Run:** 5 virtual users for 1 minute, each a Demo Bank user without MFA (CIO, service desk
  supervisor, change manager, employee). Each user signs in once and then loops over their ITSM
  pages and `/api/v1/me`. Nobody pauses between requests, so this is heavier than five people.
- **Data:** the Phase 4 seed: 101 configuration items, about 320 incidents, 72 changes, 120
  requests, 24 patches and twelve months of KPIs.
- **Server:** a production build (`pnpm build && pnpm start:web`, one Node process) with
  PostgreSQL 16 and Redis 7 on the same container: 4 vCPU, 15 GB RAM.
- **Tool:** k6 v1.8.3, run with `--no-usage-report`.

## Results (20 December 2026)

| Measure | Result | Threshold |
|---|---|---|
| Requests | 2,594 (43 a second), 472 iterations | |
| Failed requests | 0% | < 1% |
| Checks (status 200, no missing messages) | 100% (4,708 of 4,708) | > 99% |
| Page response time, p95 | 187 ms (median 124 ms, max 297 ms) | < 2 s |
| API response time, p95 | 72 ms (median 57 ms) | < 1 s |

Every threshold passed. The pages render on the server and hit the database on every request.
There is no caching yet, and none is needed at this size.

## Notes

- Sign-in is rate limited (10 a minute per IP), so the script signs each user in once in
  `setup()` and shares the session cookies with the virtual users.
- Run it again after `pnpm db:reset`: the numbers depend on the seed and the machine.
