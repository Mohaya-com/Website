# Deployment kit

| Path | What |
| --- | --- |
| [`helm/murshid/`](helm/murshid/) | Helm chart: web, worker, the migration job, the provision job, ingress, network policies, autoscaling. Every setting is explained in `values.yaml`. |
| [`single-server/`](single-server/) | Docker Compose on one Linux server, for demos and pilots: [SINGLE-SERVER.md](../docs/ops/SINGLE-SERVER.md) |
| [`sql/bootstrap.sql`](sql/bootstrap.sql) | The DBA's one-time script: roles, database, schemas, pgvector |
| [`../docker/Dockerfile`](../docker/Dockerfile) | The image all three processes run |

Guides, in `docs/ops/`: [INSTALL.md](../docs/ops/INSTALL.md) (start here),
[UPGRADE.md](../docs/ops/UPGRADE.md), [SIZING.md](../docs/ops/SIZING.md),
[BACKUP-RESTORE.md](../docs/ops/BACKUP-RESTORE.md) and [KEY-ROTATION.md](../docs/ops/KEY-ROTATION.md).

Check the chart after changing it:

```bash
helm lint deploy/helm/murshid --set existingSecret=x --set config.APP_URL=https://murshid.example \
  --set config.S3_ENDPOINT=https://s3.example
helm template m deploy/helm/murshid --kube-version 1.30.0 --set existingSecret=x \
  --set config.APP_URL=https://murshid.example --set config.S3_ENDPOINT=https://s3.example \
  | kubeconform -strict -summary -kubernetes-version 1.30.0
```

`helm template` needs `--kube-version`: without a cluster it assumes 1.20, below the chart's
minimum (1.27).
