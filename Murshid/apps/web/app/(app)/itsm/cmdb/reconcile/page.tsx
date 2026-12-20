import { DISCOVERY_COLUMNS, listReconciliations } from "@murshid/core/itsm";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { applyReconciliationAction, runReconciliationAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { BackLink, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.cmdb"))("reconcile.title") };
}

export default async function ReconcilePage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { ctx } = await requirePage("itsm.cmdb:manage", { tenantWide: true });
  const t = await getTranslations("itsm.cmdb");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const runs = await listReconciliations(ctx, 20);
  const wanted = (await searchParams).run;
  const run = runs.find((r) => r.id === wanted) ?? runs[0] ?? null;
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  return (
    <>
      <BackLink href="/itsm/cmdb" label={tc("back")} />
      <PageHeader title={t("reconcile.title")} description={t("reconcile.subtitle")} />
      <Section title={t("reconcile.upload")} className="mb-6">
        <p className="mb-3 text-sm text-muted-foreground">{t("reconcile.columns", { columns: DISCOVERY_COLUMNS.join(", ") })}</p>
        <ActionForm
          action={runReconciliationAction}
          submitLabel={t("reconcile.run")}
          variant="accent"
          columns={2}
          fields={[
            { name: "file", label: t("reconcile.file"), type: "file", required: true, accept: ".csv,text/csv" },
            { name: "source", label: t("reconcile.source"), type: "text", maxLength: 60, dir: "ltr", defaultValue: "discovery", hint: t("reconcile.sourceHint") },
          ]}
        />
      </Section>

      {run ? (
        <Section
          title={t("reconcile.result", { when: when(run.createdAt) })}
          className="mb-6"
          actions={run.applied ? <Badge variant="success">{t("reconcile.applied")}</Badge> : <Badge variant="warning">{t("reconcile.notApplied")}</Badge>}
        >
          <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {(
              [
                ["total", run.total],
                ["matched", run.matched],
                ["drifted", run.drifted],
                ["missing", run.missing],
                ["unknown", run.unknown],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-md border border-border p-3">
                <dt className="text-xs text-muted-foreground">{t(`reconcile.${k}`)}</dt>
                <dd className="text-xl font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {run.report.errors.length ? (
            <div className="mb-4">
              <h3 className="mb-1 text-sm font-medium">{t("reconcile.errors")}</h3>
              <ul className="list-disc ps-5 text-sm text-destructive" dir="ltr">
                {run.report.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {run.report.drifted.length ? (
            <div className="mb-4">
              <h3 className="mb-2 text-sm font-medium">{t("reconcile.driftTitle")}</h3>
              <Table scrollLabel={t("reconcile.driftTitle")}>
                <THead>
                  <tr>
                    <TH>{t("name")}</TH>
                    <TH>{t("reconcile.field")}</TH>
                    <TH>{t("reconcile.inCmdb")}</TH>
                    <TH>{t("reconcile.discovered")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {run.report.drifted.map((d, i) => (
                    <TR key={i}>
                      <TD>
                        <Link href={`/itsm/cmdb/${d.ciId}`} className="text-accent hover:underline">
                          <bdi>{d.name}</bdi>
                        </Link>
                      </TD>
                      <TD className="font-mono text-xs">{d.field}</TD>
                      <TD className="font-mono text-xs">{d.cmdb ?? "—"}</TD>
                      <TD className="font-mono text-xs">{d.discovered}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("reconcile.missingTitle")}</h3>
              {run.report.missing.length ? (
                <ul className="flex flex-wrap gap-x-3 text-sm">
                  {run.report.missing.map((n) => (
                    <li key={n}>
                      <bdi>{n}</bdi>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">—</p>
              )}
            </div>
            <div>
              <h3 className="mb-1 text-sm font-medium">{t("reconcile.unknownTitle")}</h3>
              {run.report.unknown.length ? (
                <ul className="flex flex-wrap gap-x-3 text-sm">
                  {run.report.unknown.map((n) => (
                    <li key={n}>
                      <bdi>{n}</bdi>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">—</p>
              )}
            </div>
          </div>
          {!run.applied ? (
            <div className="mt-4 flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">{t("reconcile.applyHint")}</p>
              <ActionButton action={applyReconciliationAction.bind(null, run.id)} variant="accent" confirmText={t("reconcile.applyConfirm")} className="self-start">
                {t("reconcile.apply")}
              </ActionButton>
            </div>
          ) : null}
        </Section>
      ) : null}

      {runs.length > 1 ? (
        <Section title={t("reconcile.history")}>
          <ul className="flex flex-col gap-1 text-sm">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Link href={`/itsm/cmdb/reconcile?run=${r.id}`} className="text-accent hover:underline" aria-current={r.id === run?.id ? "true" : undefined}>
                  {when(r.createdAt)}
                </Link>
                <span className="text-muted-foreground">
                  <bdi>{r.fileName ?? r.source}</bdi> · {t("reconcile.summary", { matched: r.matched, drifted: r.drifted, missing: r.missing, unknown: r.unknown })}
                </span>
                {r.runByName ? (
                  <span className="text-xs text-muted-foreground">
                    <bdi>{r.runByName}</bdi>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
