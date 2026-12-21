# Upgrading Murshid

An upgrade is a new image and `helm upgrade`. The migration job changes the database first,
then the web pods are replaced one at a time while the old ones keep serving. Nobody is signed
out. This guide covers the routine, the rule that keeps it safe, and what to do when a
migration fails. Installation is in [INSTALL.md](INSTALL.md).

## Before

1. **Read the release notes.** They list the release's migrations and say whether any of them
   needs downtime. A routine release needs none.
2. **Upgrade staging first**, with a copy of production's data where the bank's policy allows.
   Note how long the migration job took.
3. **Back up.** Check that point-in-time recovery is current, and take a logical backup
   (`pnpm backup`, [BACKUP-RESTORE.md](BACKUP-RESTORE.md)). Note the time: it is the restore
   point if the upgrade has to be undone.
4. **Build and push the image** ([INSTALL.md](INSTALL.md), step 1), and note its digest.

## Upgrade

```bash
helm upgrade murshid deploy/helm/murshid -n murshid -f murshid-values.yaml \
  --set image.tag="0.2.0@sha256:<digest>" --wait --timeout 30m
```

What happens:

1. The **migrate job** applies the new migrations as `murshid_owner`, while the old pods keep
   serving. Their readiness check accepts a database that is ahead of their code, and a
   migration that is still running doesn't count as failed, so they stay in service.
2. The **web pods** are replaced one at a time (one extra pod, none removed before its
   replacement is ready). A new pod receives traffic once its readiness check passes. An old
   pod leaves the Service first and has 30 seconds in all to finish its requests.
3. The **worker** is replaced. For a few seconds two workers may run. That is safe: every sweep
   claims rows with `SKIP LOCKED` or rewrites only its own rows.
4. The **provision job** loads any new framework pack versions and templates. It leaves
   tenants and people as they are.

Then run `helm test murshid -n murshid`, sign in, and open a page from each area the release
changed.

## Why it's safe: backward-compatible migrations

During the rollout, and after a rollback, the previous version's code runs against the new
schema. So every Murshid migration is written to be **backward compatible**, in two steps
(expand, then contract):

| Change | Release N (expand) | Release N+1 or later (contract) |
| --- | --- | --- |
| New column | Add it nullable or with a default | Make it `NOT NULL` once every row has a value |
| Rename a column | Add the new column, write both, read the new one | Drop the old column |
| Drop a column or table | Stop using it | Drop it |
| New constraint on existing rows | `NOT VALID` | `VALIDATE CONSTRAINT` |
| Index on a large table | `CREATE INDEX CONCURRENTLY` | |
| Backfill | In batches, from the worker, not in the migration | |

A release that can't follow this rule says so in its notes and asks for a maintenance window.

## Readiness and the database

Each web pod checks the database's migration state on every readiness probe
(`/api/health/ready`, `checks.migrations`):

| Database state | Ready? | Why |
| --- | --- | --- |
| Behind this image's code | No | A new pod waits for the migration job |
| Same as this image, or ahead of it | Yes | Ahead is normal for an old pod during a rollout or after a rollback |
| A migration running | Yes | It might still succeed |
| A migration failed | **No, on every pod** | The schema is half-changed (below) |

A failed migration takes Murshid out of service deliberately. Prisma doesn't wrap a migration
in a single transaction, so a migration that stops half-way leaves some of its statements
applied. Neither the old nor the new code has been tested against that schema, and for a
compliance record it is safer to stop than to write into it.

## When a migration fails

**Symptoms.** `helm upgrade` fails with a hook error. The pods are not replaced, but every pod
becomes unready, and `/api/health/ready` says `1 migration(s) failed; see docs/ops/UPGRADE.md`.
A migration job that was killed (its deadline, a node failure) leaves no error. Its migration
counts as failed an hour after it started.

**1. Find out what happened.** The failed job is kept for its logs:

```bash
kubectl -n murshid logs job/murshid-migrate
```

`prisma migrate status` names the failed migration. Run it in a one-off pod from the new image
with the owner URL:

```bash
kubectl -n murshid run murshid-prisma --rm -it --restart=Never \
  --image=registry.bank.example/murshid:0.2.0 \
  --overrides='{"spec":{"containers":[{"name":"murshid-prisma","image":"registry.bank.example/murshid:0.2.0","stdin":true,"tty":true,"workingDir":"/app/packages/db","command":["node_modules/.bin/prisma","migrate","status"],"envFrom":[{"secretRef":{"name":"murshid-env"}}],"securityContext":{"runAsNonRoot":true,"runAsUser":1000,"allowPrivilegeEscalation":false}}]}}'
```

Until it is resolved, `prisma migrate deploy` refuses to apply anything (error P3009).

**2. Choose a way out.**

- **Fix forward** (most cases: a lock timeout, a full disk, a row that breaks a new
  constraint). Compare the migration's `migration.sql`, which is in the image under
  `/app/packages/db/prisma/migrations/<name>/`, with the database, and either:
  - **undo** the statements that ran, fix the cause, and mark the migration rolled back. Then
    run `helm upgrade` again, which re-runs it:
    `prisma migrate resolve --rolled-back <name>`; or
  - **finish** the statements that didn't run, by hand, and mark it applied:
    `prisma migrate resolve --applied <name>`. Then run `helm upgrade` again for the rest.

  Use the one-off pod above with `migrate resolve …` as the command. Readiness recovers on the
  next probe after the migration is resolved.
- **Restore** when the cause isn't clear, or data was changed. Point-in-time recover the
  database to the time noted under "Before", or `pnpm restore` the backup into a new database
  ([BACKUP-RESTORE.md](BACKUP-RESTORE.md), "Restoring production"). Then roll back the release
  (below).

**3. Record it.** Record the incident, the cause and what was done. Send the migration's name
and the job's log with the bug report.

## Rolling back

```bash
helm history murshid -n murshid
helm rollback murshid <revision> -n murshid --wait
```

A rollback returns the Deployments to the previous image. It doesn't reverse migrations: the
previous version runs on the newer schema, which works because of the expand/contract rule, and
its readiness check accepts a database that is ahead. To go back further than a release whose
notes list a contract step (a dropped column or table), restore the database as well.

## After

- Run `pnpm backup:drill --record` on staging after every major upgrade
  ([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).
- Check Admin › Audit the next morning. The nightly verification covers the upgrade day's audit
  chain.
