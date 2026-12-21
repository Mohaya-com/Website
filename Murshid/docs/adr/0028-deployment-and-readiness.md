# 0028. One image and a Helm chart; migrations run as a job; readiness accepts a database ahead of the code and fails closed on a failed migration

**Status:** accepted, Phase 6.

## Context

Banks run Murshid in their own data centres or a KSA cloud region, usually on Kubernetes, with
change windows, a DBA who owns the database server, and an expectation of upgrades without
downtime. PLAN 6.6 asks for a deployment kit. The decisions here shape every later release:
how migrations run, which role each process holds, and what "ready" means.

## Decision

- **One image, three processes.** Web, worker and the migration job run the same image
  (`docker/Dockerfile`) with different commands: production dependencies only, uid 1000, a
  read-only root filesystem, and `tini` as PID 1. A provision command creates the first tenant.
- **A Helm chart** (`deploy/helm/murshid`) rather than raw manifests or an operator. The
  migration job is a `pre-install,pre-upgrade` hook, so a failed migration stops the release
  before any pod changes. Provision is a `post-install,post-upgrade` hook and idempotent.
- **The owner role stays in the jobs.** Only the migration and provision jobs get
  `DATABASE_OWNER_URL`. The web and worker pods run as `murshid_app` and `murshid_platform`. The
  last runtime use of the owner role (SCIM's check across tenants) became a narrow
  `SECURITY DEFINER` function.
- **The DBA bootstraps.** `deploy/sql/bootstrap.sql` creates the roles, the database and
  pgvector, so superuser credentials need never enter the cluster. A bootstrap job exists for
  installations that prefer it.
- **Readiness reads the migration state** on every probe:
  - a database *behind* the image's `EXPECTED_MIGRATION` fails it, so new pods wait for the
    migration job;
  - a database *ahead* passes, so old pods keep serving during a rollout and after a rollback;
  - a *running* migration passes;
  - a *failed* migration fails every pod. Prisma doesn't wrap a migration in one transaction, so
    a failed one may be half-applied. Neither version has been tested on that schema, and for a
    compliance record it is safer to stop than to write. A migration that started over an hour
    ago and never finished counts as failed (a killed job leaves no error).
- **Migrations are backward compatible** (expand, then contract), because old code runs on the
  new schema during every rollout and after a rollback. A release that can't follow the rule
  says so and asks for a maintenance window.
- **The worker's liveness** is a heartbeat file, written independently of Redis. A Redis outage
  doesn't restart the worker, but a stuck event loop does.

## Consequences

- Upgrades are rolling and need no downtime as long as the expand/contract rule holds. Rollback
  is `helm rollback` without touching the database, except past a contract step.
- A failed migration is an outage until someone resolves it (`docs/ops/UPGRADE.md`, rehearsed
  in Phase 6). We accept that in exchange for never running on a half-changed schema.
- The image is large (about 2.2 GB, more with Chromium), because the worker and the jobs run
  TypeScript through `tsx` and the workspace's dependencies are installed as a whole. A bundled
  build of the worker and jobs could shrink it later.
- Every new environment variable has to be added in two places, `.env.example` and the chart.
  CLAUDE.md lists this.
