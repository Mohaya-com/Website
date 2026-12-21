# Sizing Murshid

How much to give each component, from the Phase 6 load test ([docs/load/phase6-load.md](../load/phase6-load.md))
and measurements taken for this guide. Where a figure is an estimate rather than a measurement,
the guide says so. After the first month in production, replace the estimates with your own
numbers (the last section says how).

## What was measured

On one container with 4 vCPU and 15 GB RAM, running the web process, PostgreSQL 16, Redis 7 and
the load generator together, against Demo Bank grown to 50,000 tasks and 100,000 ITSM records:

| Measurement | Value |
| --- | --- |
| CPU per request, web process | about 36 ms. Server rendering keeps one core busy per process. |
| Throughput of one web process | 30 requests a second with dashboards at 0.81 s p95, saturated at about 35 |
| Memory of one web process | 280 MB idle; 860 MB typical and 1.0 GB peak at 50 virtual users |
| Memory of the worker | about 310 MB with its sweeps running |
| Worker sweeps at that volume | each under 0.5 s in steady state; nightly full audit-chain check 1.4 s for 249,000 entries |
| Database size | 548 MB, of which the audit log is 347 MB (249,833 entries) |
| Logical backup (`pg_dump -Fc`) | 59 MB in 6 s; restore in one transaction, indexes included, 6 s |

A request here is a page view: the test opened full pages, one after another. Writes under
load were not measured (phase6-load.md, "Not covered").

## From people to web pods

A person working in Murshid opens a page every 20–30 seconds or more (reading a dashboard,
filling in a form, waiting for a colleague). Planning figures:

- **One web pod** (1 CPU) is planned at **20 requests a second**: two-thirds of what it
  sustains, which is where the autoscaler (70% CPU) adds the next pod.
- **One active person** makes about **one request every 10 seconds**. This is deliberately
  pessimistic: it allows for writes, uploads, exports and the notification stream.
- So **one web pod serves about 200 people active at the same moment**. (The load report's
  "several hundred" is a saturated process with a page every 20–30 seconds; this guide keeps a
  margin.)
- **Active at the same moment** is a fraction of named users: about **25% at the busiest hour**
  for the GRC and IT teams who work in Murshid daily, and much less for staff who only use the
  self-service portal.

Keep at least two web pods in every profile, for availability during node failures and
upgrades.

## Profiles

| | Small | Medium | Large |
| --- | --- | --- | --- |
| Typical use | GRC, risk and IT teams | Adds ITSM for the IT department | Adds the self-service portal for the whole bank |
| Named users | up to 500 | up to 2,000 | up to 10,000 (most only use the portal) |
| Peak active | ~125 | ~500 | ~1,200 |
| Web pods (1 CPU, 1 GiB each) | 2 (HPA 2–3) | 3 (HPA 3–6) | 6 (HPA 6–10) |
| Worker | 1 pod, 0.25 CPU, 512 MiB | 1 pod, 0.5 CPU, 512 MiB | 1 pod, 1 CPU, 1 GiB |
| PostgreSQL | 4 vCPU, 16 GB, 100 GB SSD | 8 vCPU, 32 GB, 250 GB SSD | 16 vCPU, 64 GB, 500 GB SSD |
| PostgreSQL `max_connections` | 100 (with `DATABASE_POOL_MAX=5`) | 200 | 300, or a pooler |
| Redis | 0.5 vCPU, 512 MB | 1 vCPU, 1 GB | 1 vCPU, 2 GB |
| Object store, first year | 100 GB | 500 GB | 1–2 TB |

PostgreSQL is sized for its working set, not for CPU. The busiest pages are tenant-wide
aggregates over tasks, ITSM records and SLA timers, which should stay in memory: give
`shared_buffers` about a quarter of RAM and `effective_cache_size` about three-quarters. One
worker is enough in every profile: its sweeps take a fraction of their interval even at the
load-test volume.

The web pods have no CPU limit, so a pod can briefly use more than its request. The chart's
defaults (`web.resources` in `values.yaml`) are the Small/Medium pod: 1 CPU and 1 GiB requested,
2 GiB limit.

## Database connections

Each Murshid process opens up to two connection pools (the app role and the platform role) of
`DATABASE_POOL_MAX` connections each (10 by default). At the peak of a rolling upgrade:

```
connections ≈ (web pods at the autoscaler's maximum + 1 surge + 2 workers) × 2 × DATABASE_POOL_MAX + 5
```

The 5 is the migration and provision jobs and an administrator. With the chart's defaults (up to
6 web pods): (6 + 1 + 2) × 2 × 10 + 5 = 185. PostgreSQL's default `max_connections` is 100.
Either raise it (each idle connection costs a few MB of RAM on the server), or lower
`DATABASE_POOL_MAX`. Five per pool is enough for a 1-CPU pod. A pool is rarely full, so these
are ceilings, not the usual count.

A connection pooler (PgBouncer in transaction mode) should work: Murshid sets its tenant
context with transaction-local settings only. It hasn't been tested yet; test it in staging
before relying on it.

## Storage growth

**Database.** Measured sizes, indexes included:

| Record | Size |
| --- | --- |
| Audit log entry (every change to any record) | 1.4 KB |
| Task | 1.0 KB |
| Incident, with its SLA timers and linked items | 1.4 KB |
| Service request, change | 0.4–1.3 KB |

The audit log dominates, because every change writes one entry and entries are never deleted.
As an estimate, an active person makes 20–50 changes on a working day. 500 active people
therefore add up to 25,000 entries, or 35 MB, a working day. That comes to **about 9 GB a year of
audit log for a Medium bank, and about 12 GB with the records themselves**. Check the estimate
against the real growth after a month (below). Size the volume for three years plus 50%
headroom.

**Object store.** Evidence files (up to 20 MB each), generated documents, and each tenant's
monthly ITSM evidence packages, written once and kept. Growth depends almost entirely on how
much evidence people upload, so measure it after the first month. Versioning and Object Lock
keep every object, so plan for the retention period
([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).

**Backups.** A logical backup is about a ninth of the database's size (59 MB for 548 MB). It
took 6 seconds to dump and 6 to restore, so a database 100 times larger would take roughly 10
minutes each way. Add point-in-time recovery's base backups and WAL at the platform's usual
ratio.

**Redis.** Queues, rate-limit counters and locks only: a few MB in practice. It needs no
persistence and no backup.

## The image

The image is about 2.2 GB without Chromium and a few hundred MB more with it
(`WITH_PDF=true`). Each node pulls it once per version; keep two versions cached for rollbacks.

## Measuring your own installation

After a month, replace the estimates above with your numbers:

| Question | Where to look |
| --- | --- |
| Web CPU and memory per pod | `kubectl top pods -n murshid`; the HPA's current replicas (`kubectl get hpa`) |
| Request rate and latency | The ingress controller's metrics, or the OpenTelemetry traces (`OTEL_EXPORTER_OTLP_ENDPOINT`) |
| Database growth | `SELECT pg_size_pretty(pg_database_size('murshid'));` monthly, and the largest tables with `pg_total_relation_size` |
| Connections in use | `SELECT usename, count(*) FROM pg_stat_activity WHERE datname = 'murshid' GROUP BY 1;` |
| Slow statements | `pg_stat_statements`, ordered by total time |
| Worker sweeps | The worker's `sweep done` log lines (`ms` is the duration; logged when a sweep changed something or took a second or more) and `audit chains verified` |

To test a change of size before making it, run the load test against staging
([docs/load/README.md](../load/README.md)).
