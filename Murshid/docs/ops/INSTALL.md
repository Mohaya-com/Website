# Installing Murshid

This guide installs Murshid in a bank's own Kubernetes cluster, in its data centre or a private
cloud region in the Kingdom. It is written for the platform team and the DBA. A first
installation takes about half a day once the prerequisites are in place.

Murshid runs as three processes from one image:

| Process | Kubernetes object | Does |
| --- | --- | --- |
| web | Deployment `<release>-web` (2+ pods, autoscaled) | The application and its API, port 3100 |
| worker | Deployment `<release>-worker` (1 pod) | Queues, reminders, escalations, SLA timers, rollups, nightly checks |
| migrate | Job, before every install and upgrade | Applies database migrations as the owner role |

A fourth job, `provision`, creates the first tenant and its administrator after the install.
State lives in PostgreSQL and the evidence store only. Redis holds queues, rate-limit counters
and locks.

Related guides: [UPGRADE.md](UPGRADE.md), [SIZING.md](SIZING.md),
[BACKUP-RESTORE.md](BACKUP-RESTORE.md), [KEY-ROTATION.md](KEY-ROTATION.md), and the security
reviews in `docs/security/`.

For a demo or a pilot on one Linux server, without Kubernetes, use [SINGLE-SERVER.md](SINGLE-SERVER.md).

## What you need

| Component | Requirement |
| --- | --- |
| Kubernetes | 1.27 or later, Helm 3. An ingress controller (the examples use ingress-nginx). A CNI that enforces NetworkPolicy (Calico, Cilium) if you keep the chart's policies on. |
| PostgreSQL | 16, with the pgvector extension available. Highly available (Patroni, or the platform's managed service), TLS, point-in-time recovery. A superuser once, for the bootstrap. |
| Redis | 7, with a password (and TLS where the network calls for it). No persistence needed. |
| Object store | S3-compatible (MinIO, Ceph RGW, StorageGRID, a cloud bucket in the Kingdom) with versioning and Object Lock. A ReadWriteMany volume also works (`STORAGE_DRIVER=fs`). |
| Email | An SMTP relay the cluster can reach. |
| Identity | Optional: a SAML 2.0 or OIDC identity provider for single sign-on, and SCIM 2.0 provisioning. |
| Registry | A container registry the cluster pulls from. |
| Certificates | A TLS certificate for Murshid's host name, and the CA certificates of your internal services. |

**Data residency.** Every component above must run in the Kingdom: the bank's data centres or
a KSA cloud region. AI features are off for a new tenant. A tenant administrator turns them on
in Admin › AI, and any provider outside the bank (Anthropic, or an OpenAI-compatible endpoint)
sends prompt text out of the bank. Take that decision, and the provider's contract, through the
bank's approval process before entering a key.

How big each component should be: [SIZING.md](SIZING.md).

## 1. Build the image

Build from the `Murshid/` directory and push to your registry:

```bash
docker build -f docker/Dockerfile -t registry.bank.example/murshid:0.1.0 .
docker push registry.bank.example/murshid:0.1.0
```

- `--build-arg WITH_PDF=false` leaves Chromium and its fonts out (the image is about 2.2 GB
  without them, a few hundred MB more with them). Evidence packages are then XLSX and JSON only, and PDF report exports are unavailable. Set
  `pdf.enabled: false` in the values to match.
- `--build-arg NODE_IMAGE=registry.bank.example/mirror/node:22-bookworm-slim` builds from your
  mirror of the base image. Use Node 22.21 or later (the default base has 22.24).
- The build downloads npm packages, Debian packages and, with PDF, Chromium from the
  Playwright CDN. In an air-gapped build, point npm at your registry mirror (an `.npmrc` with
  `registry=`), apt at your Debian mirror, and set `PLAYWRIGHT_DOWNLOAD_HOST` to your mirror
  of the Chromium builds.
- `pnpm sbom` writes a CycloneDX bill of materials for the release
  (`docs/security/DEPENDENCIES.md`).
- Deploy by digest (`tag@sha256:…`), not by tag, so every pod runs exactly the image you
  scanned.

The image runs as uid 1000 with a read-only root filesystem. The chart mounts the only writable
paths: `/tmp`, the Next.js cache and, for `fs` storage, `/app/.data`.

## 2. Prepare the database

Your DBA runs [`deploy/sql/bootstrap.sql`](../../deploy/sql/bootstrap.sql) once, as a
superuser. It creates three login roles, the database, the `app` and `auth` schemas and the
`vector` extension:

```bash
export MURSHID_OWNER_PASSWORD=$(openssl rand -hex 32)
export MURSHID_APP_PASSWORD=$(openssl rand -hex 32)
export MURSHID_PLATFORM_PASSWORD=$(openssl rand -hex 32)
psql "host=db.bank.example dbname=postgres user=postgres sslmode=verify-full" \
     -v dbname=murshid -f deploy/sql/bootstrap.sql
```

Hex passwords need no escaping in a connection URL. If you use other characters,
percent-encode them in the URLs of step 3.

| Role | Used by | Privileges |
| --- | --- | --- |
| `murshid_owner` | The migrate and provision jobs, one-off commands | Owns every table. Never given to the web or worker pods. |
| `murshid_app` | Web and worker | Every query passes row-level security: a tenant sees only its own rows. |
| `murshid_platform` | Web and worker | The global framework catalogue and tenant lifecycle |

None of the three is a superuser or may bypass row-level security. The role names are fixed:
the migrations grant to them by name.

**On a managed PostgreSQL** (no true superuser), the provider's administrator role can usually
create the roles and the database, and pgvector must be on the provider's extension list. The
two `ALTER FUNCTION … LEAKPROOF` lines at the end of the script need a real superuser. Where
that's refused, delete them and run the rest. Murshid stays correct, only slower on large
tables (`docs/load/README.md`, "Enum filters and row-level security").

**Alternative:** the chart can run the bootstrap itself, as a job before the migrations, with
`bootstrap.enabled: true` and `bootstrap.adminSecret` naming a Secret with a
`DATABASE_ADMIN_URL` key (a superuser URL). Most banks prefer the DBA to run the script and keep
the superuser credentials out of the cluster.

## 3. Create the Secret

Murshid's credentials go in one Kubernetes Secret, one key per environment variable. Create it
with your secret manager (External Secrets Operator, Vault, Sealed Secrets), or from a file
that never leaves the administrator's machine:

```bash
umask 077
cat > murshid.env <<EOF
DATABASE_OWNER_URL=postgresql://murshid_owner:${MURSHID_OWNER_PASSWORD}@db.bank.example:5432/murshid?sslmode=verify-full
DATABASE_URL=postgresql://murshid_app:${MURSHID_APP_PASSWORD}@db.bank.example:5432/murshid?sslmode=verify-full
DATABASE_PLATFORM_URL=postgresql://murshid_platform:${MURSHID_PLATFORM_PASSWORD}@db.bank.example:5432/murshid?sslmode=verify-full
REDIS_URL=rediss://:<redis password>@redis.bank.example:6380/0
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
SECRETS_KEYRING=k$(date +%Y)a:$(openssl rand -base64 32)
S3_ACCESS_KEY_ID=<access key>
S3_SECRET_ACCESS_KEY=<secret key>
SMTP_USER=<smtp user>
SMTP_PASSWORD=<smtp password>
EOF
kubectl create namespace murshid
kubectl -n murshid create secret generic murshid-env --from-env-file=murshid.env
shred -u murshid.env
```

| Key | Required | Notes |
| --- | --- | --- |
| `DATABASE_OWNER_URL` | yes | Given only to the migrate and provision jobs |
| `DATABASE_URL`, `DATABASE_PLATFORM_URL` | yes | Web and worker |
| `REDIS_URL` | yes | `rediss://` for TLS |
| `BETTER_AUTH_SECRET` | yes | Signs sessions and encrypts TOTP secrets. Changing it later makes every enrolled authenticator invalid ([KEY-ROTATION.md](KEY-ROTATION.md)). |
| `SECRETS_KEYRING` | for integrations | Wraps the credentials tenants store for ServiceNow, Jira and Microsoft 365. Set `config.SECRETS_ACTIVE_KEY` to its key id (`k2027a` above). |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | with `s3` storage | Or leave them out and use the pod's identity, where the store supports it |
| `SMTP_USER`, `SMTP_PASSWORD` | if the relay authenticates | |
| `ANTHROPIC_API_KEY`, `OPENAI_COMPAT_API_KEY`, `EMBEDDINGS_API_KEY` | no | Only after the approval described under "Data residency" |

The database URLs use `sslmode=verify-full`. If your database certificate comes from an
internal CA, give the chart that CA (`trustedCa` in step 4). Keep a copy of every value in the
bank's secret manager: they are not in any backup ([BACKUP-RESTORE.md](BACKUP-RESTORE.md)).

## 4. Write the values

Copy the parts you need from `deploy/helm/murshid/values.yaml`, which explains every setting.
A typical file:

```yaml
image:
  repository: registry.bank.example/murshid
  tag: "0.1.0@sha256:<digest>"
existingSecret: murshid-env

config:
  APP_URL: https://murshid.bank.example
  S3_ENDPOINT: https://s3.bank.example
  S3_REGION: me-central-1
  S3_BUCKET: murshid-evidence
  SMTP_HOST: smtp.bank.example
  MAIL_FROM: "Murshid <murshid@bank.example>"
  SECRETS_ACTIVE_KEY: k2027a
  # Your identity provider's origins, for OIDC single sign-on.
  AUTH_TRUSTED_ORIGINS: https://login.microsoftonline.com
  # Hosts tenants may connect integrations to.
  INTEGRATIONS_ALLOWED_HOSTS: servicenow.bank.example,jira.bank.example

# Your internal CAs (database, S3, SMTP, identity provider), from a ConfigMap.
trustedCa:
  configMap: bank-ca
  key: ca.crt

ingress:
  className: nginx
  tls:
    secretName: murshid-tls

networkPolicy:
  egress:
    enabled: true
    to:
      - to: [{ ipBlock: { cidr: 10.20.0.0/24 } }]   # PostgreSQL and Redis
        ports: [{ protocol: TCP, port: 5432 }, { protocol: TCP, port: 6380 }]
      - to: [{ ipBlock: { cidr: 10.30.0.0/24 } }]   # S3 and SMTP
        ports: [{ protocol: TCP, port: 443 }, { protocol: TCP, port: 587 }]

provision:
  tenant:
    slug: acme-bank
    nameAr: "بنك أكمي"
    nameEn: "Acme Bank"
    adminEmail: grc.admin@bank.example
    adminName: "GRC Administrator"
  platformAdmin:
    email: platform.ops@bank.example
    name: "Platform Operations"
  passwordSecret: murshid-provision
```

The ingress host comes from `APP_URL` unless you set `ingress.host`. The chart refuses to
render without `existingSecret` and an `https://` `APP_URL`, or with `fs` storage and no
volume.

**Storage.** With more than one pod, use `s3`, or `fs` with `persistence.enabled: true` and a
ReadWriteMany storage class. Files are written once and never overwritten. Turn on versioning
and Object Lock in the bucket.

**PDF.** `pdf.enabled: true` (the default) needs an image built with PDF. It gives the pods a
256 MB in-memory `/dev/shm` for Chromium.

**Egress.** With `networkPolicy.egress.enabled`, the pods reach only DNS and the destinations you
list. List everything Murshid calls: PostgreSQL, Redis, the object store, SMTP, the identity
provider, the integrations, and the AI provider if one is approved. Without it, the pods can
reach anything the cluster can.

**Outbound proxy.** If the internet is reached through a proxy, add to `extraEnv`:

```yaml
extraEnv:
  - name: HTTPS_PROXY
    value: http://proxy.bank.example:8080
  - name: NO_PROXY
    value: .svc,.cluster.local,.bank.example,10.0.0.0/8
  - name: NODE_USE_ENV_PROXY
    value: "1"
```

`NODE_USE_ENV_PROXY=1` makes Node.js 22.21+ honour `HTTPS_PROXY` for its HTTP clients. Keep every
internal service in `NO_PROXY`. Test one integration connection after the install
(Admin › Integrations, "Test connection").

## 5. Install

The passwords for the first administrators go in their own Secret, which you delete afterwards
(at least 12 characters each):

```bash
kubectl -n murshid create secret generic murshid-provision \
  --from-literal=PROVISION_ADMIN_PASSWORD="$(openssl rand -base64 18)" \
  --from-literal=PROVISION_PLATFORM_ADMIN_PASSWORD="$(openssl rand -base64 18)"
# Read them once, to hand to the two administrators over a secure channel:
kubectl -n murshid get secret murshid-provision -o go-template='{{range $k,$v := .data}}{{$k}}={{$v|base64decode}}{{"\n"}}{{end}}'

helm upgrade --install murshid deploy/helm/murshid -n murshid \
  -f murshid-values.yaml --wait --timeout 20m
```

What happens, in order:

1. (`bootstrap.enabled` only) the bootstrap job prepares the database.
2. The migrate job applies every migration as `murshid_owner`. If it fails, nothing else is
   installed: `kubectl -n murshid logs job/murshid-migrate`.
3. The web and worker Deployments start. A web pod receives traffic only once
   `/api/health/ready` reports the database, Redis and the migrations as fine.
4. The provision job loads the framework catalogue, the framework packs and the template
   library. It creates the tenant and its first Tenant Admin, and the platform administrator if
   one is given. It doesn't change what already exists, so it runs harmlessly on every upgrade.

Then check:

```bash
kubectl -n murshid get pods
helm test murshid -n murshid
curl -s https://murshid.bank.example/api/health/ready
kubectl -n murshid delete secret murshid-provision   # the passwords are no longer needed
```

## 6. Create the first tenant

Step 5 already did, if `provision.tenant` was filled in. Each tenant is a separate
organization with its own users, data and audit chain. Most installations have one.

To add another tenant later, set `provision.tenant` to the new tenant's details (and a
`passwordSecret` with its administrator's password) and run `helm upgrade` again. Each run
handles the tenant named in the values; earlier tenants are left alone.

Without Helm, from a checkout with the owner URL in the environment:

```bash
PROVISION_ADMIN_PASSWORD=… pnpm provision --tenant acme-bank --name-ar "بنك أكمي" \
  --name-en "Acme Bank" --admin-email grc.admin@bank.example --admin-name "GRC Administrator"
```

`--reset-passwords` with a new password (in the same environment variables) gives existing
administrators that password, for example when the first one was lost before anybody signed
in. A new tenant is a real one: not a demo, AI off, with the default SLA calendar and policies,
ITSM KPIs and compliance bridge rules.

## 7. First sign-in

1. The Tenant Admin signs in at `APP_URL` with the email and password from step 5. Murshid asks
   them to enrol an authenticator app (TOTP) before anything else: `MFA_REQUIRED_FOR_PRIVILEGED`
   is on.
2. In Admin, they set up the organization:
   - **SSO.** SAML or OIDC, so people sign in with their bank account. Add the identity
     provider's origins to `config.AUTH_TRUSTED_ORIGINS`.
   - **SCIM.** A token for the identity provider to create and deactivate accounts.
   - **Users, groups and roles.** Departments, and the segregation of duties the bank needs.
   - **Frameworks.** The packs the bank follows.
   - **AI.** Off until approved.
   - **Integrations.** ServiceNow, Jira Service Management, Microsoft 365.
3. The platform administrator, if created, signs in at `APP_URL/platform` to manage tenants and
   break-glass access.

## Network notes

**Client addresses.** Murshid takes the client's address from the first entry of
`X-Forwarded-For`. It uses the address for sign-in rate limits, account lockout and the audit
log. The proxy in front of Murshid must therefore set that header to the client's address,
never append to one the client sent:

- **ingress-nginx, default settings:** correct. It overwrites `X-Forwarded-For` with the
  connecting address.
- **A load balancer in front of ingress-nginx:** set `use-forwarded-headers: "true"` and
  `proxy-real-ip-cidr` to the load balancer's addresses in the controller's ConfigMap. Leave
  `compute-full-forwarded-for` off: with it on, the first entry is whatever the client sent.
- **Another proxy:** configure the equivalent (HAProxy `option forwardfor` after deleting the
  incoming header, F5 `X-Forwarded-For` replace).

To check, sign in with a wrong password from two machines: each gets its own lockout count.
If everyone shares one, the proxy is passing its own address. If a header sent with
`curl -H 'X-Forwarded-For: 1.2.3.4'` shows up in Admin › Audit, it is passing the client's.

**Uploads and live notifications.** Evidence uploads go up to 20 MB, and notifications are a
long-lived event stream. The chart's ingress annotations set ingress-nginx's body size (21 MB)
and timeouts (one hour). Other controllers need the same.

**Security headers.** Murshid sends its own Content-Security-Policy, HSTS and the other headers
(`docs/security/ASVS-REVIEW.md`). Don't add a second, different CSP at the proxy.

## Day two

| Task | Guide |
| --- | --- |
| Upgrades and rollbacks | [UPGRADE.md](UPGRADE.md) |
| Backups, restores, the monthly drill | [BACKUP-RESTORE.md](BACKUP-RESTORE.md) |
| Rotating keys and passwords | [KEY-ROTATION.md](KEY-ROTATION.md) |
| Capacity | [SIZING.md](SIZING.md) |

`pnpm secrets:rotate` and the other one-off commands run with the owner URL, from an
administrator's checkout or a one-off pod from the image:

```bash
kubectl -n murshid run murshid-oneoff --rm -it --restart=Never \
  --image=registry.bank.example/murshid:0.1.0 \
  --overrides='{"spec":{"containers":[{"name":"murshid-oneoff","image":"registry.bank.example/murshid:0.1.0","stdin":true,"tty":true,"workingDir":"/app/packages/core","command":["node","--import","tsx","src/secrets/rotate-cli.ts"],"envFrom":[{"secretRef":{"name":"murshid-env"}}],"env":[{"name":"SECRETS_ACTIVE_KEY","value":"k2027b"}],"securityContext":{"runAsNonRoot":true,"runAsUser":1000,"allowPrivilegeEscalation":false}}]}}'
```

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| Web pods never become ready, `/api/health/ready` says "database is behind" | The migrate job didn't run or failed: `kubectl logs job/<release>-migrate` |
| Ready check says a migration failed | A migration stopped half-way. [UPGRADE.md](UPGRADE.md), "When a migration fails" |
| `BETTER_AUTH_SECRET still has the development value` | The Secret holds the `.env.example` placeholder |
| Everyone is locked out after a few wrong passwords | All requests carry the proxy's address: see "Client addresses" |
| Uploads fail with 413 | The ingress body-size limit |
| Evidence packages have no PDF | `pdf.enabled` is off, or the image was built with `WITH_PDF=false` |
| The worker restarts every minute | Its heartbeat file is older than 60 seconds: the process is stuck. Check its logs before the restart (`kubectl logs --previous`). |
| A connection fails with "… is not in INTEGRATIONS_ALLOWED_HOSTS" | Add the host to `INTEGRATIONS_ALLOWED_HOSTS`. Private addresses are refused unless their host is listed. |
