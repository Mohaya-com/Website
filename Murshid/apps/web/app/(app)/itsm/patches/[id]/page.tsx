import { hasPermission, NotFoundError } from "@murshid/core";
import { getPatch, listCis } from "@murshid/core/itsm";
import { addDays, DEPLOYMENT_STATUSES, localDate } from "@murshid/shared";
import { Alert, Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { addPatchTargetsAction, cancelPatchAction, decideExceptionAction, recordDeploymentAction, requestExceptionAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { isId, PATCH_STATUS_VARIANT, SEVERITY_VARIANT } from "@/components/itsm/labels";
import { enumOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.change:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, patch: await getPatch(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { patch } = await load((await params).id);
  return { title: `${patch.ref} · ${patch.reference}` };
}

const DEPLOYMENT_VARIANT: Record<string, "muted" | "success" | "destructive" | "outline" | "warning"> = {
  pending: "muted",
  deployed: "success",
  failed: "destructive",
  not_applicable: "outline",
  excepted: "warning",
};

export default async function PatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, patch: p } = await load((await params).id);
  const t = await getTranslations("itsm.patch");
  const tc = await getTranslations("itsm.common");
  const tci = await getTranslations("itsm.cmdb");
  const format = await getFormatter();
  const open = p.status === "open" || p.status === "in_progress";
  const manage = p.can.manage && open;
  const cis = manage && hasPermission(ctx, "itsm.cmdb:read") ? (await listCis(ctx, { pageSize: 200 })).items.filter((c) => c.status !== "retired" && !p.deployments.some((d) => d.ciId === c.id)) : [];
  const day = (d: string | null) => (d ? format.dateTime(new Date(`${d}T12:00:00Z`), { dateStyle: "medium" }) : "—");
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const pendingCis = p.deployments.filter((d) => d.status === "pending" || d.status === "failed");
  const today = localDate(new Date(), ctx.settings.timeZone);

  return (
    <>
      <BackLink href="/itsm/patches" label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums text-muted-foreground">{p.ref}</bdi>
            </span>
            <bdi>{p.title}</bdi>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={PATCH_STATUS_VARIANT[p.status]}>{t(`status.${p.status}`)}</Badge>
            <Badge variant={SEVERITY_VARIANT[p.severity]}>{t(`severity.${p.severity}`)}</Badge>
            {p.overdue ? <Badge variant="destructive">{t("overdue")}</Badge> : null}
          </span>
        }
      />
      {p.exceptionPending ? (
        <Alert tone="warning" className="mb-4">
          {t("exception.pendingAlert")}
        </Alert>
      ) : null}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("deployments")}>
            <p className="mb-3 text-sm">{t("deployedOf", { deployed: p.deployed, total: p.inScope })}</p>
            {p.deployments.length ? (
              <Table scrollLabel={t("deployments")}>
                <THead>
                  <tr>
                    <TH>{t("ci")}</TH>
                    <TH>{t("environment")}</TH>
                    <TH>{tc("status")}</TH>
                    <TH>{t("deployedAt")}</TH>
                    <TH>{t("notes")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {p.deployments.map((d) => (
                    <TR key={d.ciId}>
                      <TD>
                        <Link href={`/itsm/cmdb/${d.ciId}`} className="text-accent hover:underline">
                          <bdi>{d.ciName}</bdi>
                        </Link>
                        <span className="block text-xs text-muted-foreground">{tci(`class.${d.ciClass}`)}</span>
                      </TD>
                      <TD className="text-sm">{tci(`environment.${d.environment}`)}</TD>
                      <TD>
                        <Badge variant={DEPLOYMENT_VARIANT[d.status]}>{t(`deployment.${d.status}`)}</Badge>
                      </TD>
                      <TD className="whitespace-nowrap text-sm">{when(d.deployedAt)}</TD>
                      <TD className="text-sm" dir="auto">
                        {d.notes ?? "—"}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noTargets")}</p>
            )}
            {manage && p.deployments.length ? (
              <div className="mt-4">
                <Panel title={t("record")} open={pendingCis.length > 0}>
                  <ActionForm
                    action={recordDeploymentAction.bind(null, p.id)}
                    submitLabel={t("recordSubmit")}
                    successMessage={tc("saved")}
                    columns={2}
                    fields={[
                      {
                        name: "ciIds",
                        label: t("ci"),
                        type: "checkboxes",
                        options: p.deployments.filter((d) => d.status !== "excepted").map((d) => ({ value: d.ciId, label: d.ciName })),
                        defaultValue: pendingCis.map((d) => d.ciId).join(","),
                        wide: true,
                      },
                      { name: "status", label: tc("status"), type: "select", options: enumOptions(DEPLOYMENT_STATUSES.filter((s) => s !== "excepted"), (k) => t(`deployment.${k}`)), defaultValue: "deployed" },
                      { name: "notes", label: t("notes"), type: "text", maxLength: 2000 },
                    ]}
                  />
                </Panel>
              </div>
            ) : null}
            {manage && cis.length ? (
              <div className="mt-3">
                <Panel title={t("addTargets")}>
                  <ActionForm
                    action={addPatchTargetsAction.bind(null, p.id)}
                    submitLabel={t("addTargetsSubmit")}
                    fields={[{ name: "ciIds", label: t("targets"), type: "multiselect", options: cis.map((c) => ({ value: c.id, label: `${c.name} (${tci(`class.${c.ciClass}`)})` })) }]}
                  />
                </Panel>
              </div>
            ) : null}
          </Section>

          {p.exception || (manage && !p.exception) ? (
            <Section title={t("exception.title")}>
              {p.exception ? (
                <Facts
                  items={[
                    [tc("reason"), <span key="r" className="whitespace-pre-line" dir="auto">{p.exception.reason}</span>],
                    [t("exception.expiresAt"), day(p.exception.expiresAt)],
                    [t("exception.approvedBy"), p.exception.approvedByName ? <bdi>{p.exception.approvedByName}</bdi> : t("exception.pending")],
                  ]}
                />
              ) : (
                <>
                  <p className="mb-3 text-sm text-muted-foreground">{t("exception.hint")}</p>
                  <ActionForm
                    action={requestExceptionAction.bind(null, p.id)}
                    submitLabel={t("exception.request")}
                    fields={[
                      { name: "reason", label: tc("reason"), type: "textarea", required: true, rows: 3, minLength: 10, hint: t("exception.reasonHint") },
                      { name: "expiresAt", label: t("exception.expiresAt"), type: "date", required: true, min: addDays(today, 1), defaultValue: addDays(today, 30) },
                    ]}
                  />
                </>
              )}
              {p.can.decideException ? (
                <div className="mt-4">
                  <Panel title={t("exception.decide")} open>
                    <ActionForm
                      action={decideExceptionAction.bind(null, p.id)}
                      submitLabel={t("exception.decideSubmit")}
                      fields={[
                        { name: "decision", label: t("exception.decision"), type: "select", options: enumOptions(["approve", "reject"], (k) => t(`exception.${k}`)) },
                        { name: "reason", label: tc("reason"), type: "textarea", rows: 2 },
                      ]}
                    />
                  </Panel>
                </div>
              ) : null}
            </Section>
          ) : null}

          <Section title={tc("history")}>
            <ActivityFeed items={p.activity} />
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("reference"), <bdi key="r">{p.reference}</bdi>],
                [t("vendor"), <bdi key="v">{p.vendor}</bdi>],
                [t("product"), p.product ? <bdi>{p.product}</bdi> : "—"],
                [t("releasedAt"), day(p.releasedAt)],
                [t("targetDate"), day(p.targetDate)],
                [t("owner"), p.ownerName ? <bdi>{p.ownerName}</bdi> : "—"],
                [t("completedAt"), when(p.completedAt)],
              ]}
            />
          </Section>
          {manage ? (
            <Section title={t("cancel")}>
              <ActionForm
                action={cancelPatchAction.bind(null, p.id)}
                submitLabel={t("cancel")}
                variant="destructive"
                confirmText={t("cancelConfirm")}
                fields={[{ name: "reason", label: tc("reason"), type: "textarea", required: true, rows: 2, minLength: 10, hint: tc("reasonHint") }]}
              />
            </Section>
          ) : null}
          <Section title={tc("controls")}>
            <p className="mb-2 text-xs text-muted-foreground">{tc("controlsHint")}</p>
            <ControlTags tags={p.tags} />
          </Section>
        </div>
      </div>
    </>
  );
}
