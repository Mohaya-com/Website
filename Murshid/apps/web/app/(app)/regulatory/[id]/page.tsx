import { hasPermission, NotFoundError } from "@murshid/core";
import { getUpdate, REGULATORY_STATUS_LABELS } from "@murshid/core/regulatory";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { analyseUpdateAction, decideImpactAction, submitUpdateAction } from "@/app/(app)/regulatory/actions";
import { ActionButton } from "@/components/action-button";
import { ApprovalSteps } from "@/components/approvals/steps";
import { isId, PRIORITY_VARIANT } from "@/components/itsm/labels";
import { BackLink, Facts, Section } from "@/components/itsm/parts";
import { IMPACT_DECISION_VARIANT, REGULATORY_STATUS_VARIANT } from "@/components/reports/labels";
import { TextStatusBadge } from "@/components/text-status";
import { pageContext } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

const load = cache(async (id: string) => {
  const page = await pageContext();
  if (!isId(id)) notFound();
  try {
    return { ...page, update: await getUpdate(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { update } = await load((await params).id);
  const text = await textPicker();
  return { title: `${update.ref} · ${text(update.title)}` };
}

const PRIORITY_RANK: Record<string, number> = { critical: 1, high: 2, medium: 3, low: 4 };

export default async function RegulatoryUpdatePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, update: u } = await load((await params).id);
  const t = await getTranslations("regulatory");
  const tp = await getTranslations("tasks");
  const format = await getFormatter();
  const text = await textPicker();
  const canManage = hasPermission(ctx, "regulatory:manage");
  const editable = u.status === "registered" || u.status === "analysed";
  const undecided = u.impactList.filter((i) => i.decision === "proposed").length;
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <>
      <BackLink href="/regulatory" label={t("title")} />
      <PageHeader
        title={
          <>
            <bdi className="font-mono">{u.ref}</bdi> · {text(u.title)}
          </>
        }
        description={
          <>
            <bdi>{u.issuer}</bdi>
            {u.referenceNumber ? (
              <>
                {" · "}
                <bdi>{u.referenceNumber}</bdi>
              </>
            ) : null}
          </>
        }
        actions={
          <span className="flex flex-wrap gap-2">
            <Badge variant={REGULATORY_STATUS_VARIANT[u.status]}>{text(REGULATORY_STATUS_LABELS[u.status])}</Badge>
            <TextStatusBadge status={u.textStatus as "official" | "working" | "pending"} />
          </span>
        }
      />
      <Alert className="mb-4">{t("disclaimer")}</Alert>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <Section title={t("detail.summary")}>
            <div className="flex flex-col gap-2 text-sm leading-7" dir="auto">
              {text(u.summary)
                .split("\n")
                .filter((p) => p.trim())
                .map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
            </div>
          </Section>
          <Section title={t("impacts.title", { count: u.impactList.length })}>
            {u.analysedAt ? <p className="mb-3 text-xs text-muted-foreground">{t("impacts.aiNote", { date: format.dateTime(u.analysedAt, { dateStyle: "medium", timeStyle: "short" }) })}</p> : null}
            {u.impactList.length === 0 ? <p className="text-sm text-muted-foreground">{t("impacts.none")}</p> : null}
            <ol className="flex flex-col gap-4">
              {u.impactList.map((i) => (
                <li key={i.id} className="flex flex-col gap-2 rounded-md border border-border p-3" aria-labelledby={`impact-${i.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 id={`impact-${i.id}`} className="text-sm font-semibold">
                      {i.controlId ? (
                        <Link href={`/maturity/controls/${i.controlId}`} className="text-accent hover:underline">
                          <bdi dir="ltr">{i.controlRef}</bdi>
                        </Link>
                      ) : (
                        <bdi dir="ltr">{i.controlRef}</bdi>
                      )}
                      <span className="ms-2 text-xs font-normal text-muted-foreground">{t(`impacts.type.${i.impactType}`)}</span>
                    </h3>
                    <Badge variant={IMPACT_DECISION_VARIANT[i.decision]}>{t(`impacts.decision.${i.decision}`)}</Badge>
                  </div>
                  <p className="text-sm" dir="auto">
                    {text(i.rationale)}
                  </p>
                  {i.proposedTasks.length ? (
                    <div>
                      <p className="text-xs font-medium">{t("impacts.tasks")}</p>
                      <ul className="mt-1 flex flex-col gap-1 text-xs">
                        {i.proposedTasks.map((p, k) => (
                          <li key={k} className="flex flex-wrap items-center gap-2">
                            <Badge variant={PRIORITY_VARIANT[PRIORITY_RANK[p.priority] ?? 3]}>{tp(`priority.${p.priority}`)}</Badge>
                            <span>{text(p.title)}</span>
                            <span className="text-muted-foreground">{t("impacts.dueIn", { days: p.dueInDays })}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {i.tasks.length ? (
                    <p className="text-xs">
                      {t("impacts.created")}{" "}
                      {i.tasks.map((task, k) => (
                        <span key={task.id}>
                          {k ? "، " : ""}
                          <Link href={`/tasks/${task.id}`} className="text-accent hover:underline">
                            <bdi>{task.ref}</bdi>
                          </Link>
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {i.decidedByName ? <p className="text-xs text-muted-foreground">{t("impacts.decidedBy", { name: i.decidedByName })}</p> : null}
                  {canManage && editable ? (
                    <div className="flex flex-wrap gap-2">
                      {i.decision !== "accepted" ? (
                        <ActionButton action={decideImpactAction.bind(null, i.id, "accepted")} size="sm">
                          {t("impacts.accept")}
                          <span className="sr-only"> {i.controlRef}</span>
                        </ActionButton>
                      ) : null}
                      {i.decision !== "rejected" ? (
                        <ActionButton action={decideImpactAction.bind(null, i.id, "rejected")} size="sm" variant="outline">
                          {t("impacts.reject")}
                          <span className="sr-only"> {i.controlRef}</span>
                        </ActionButton>
                      ) : null}
                      {i.decision !== "proposed" ? (
                        <ActionButton action={decideImpactAction.bind(null, i.id, "proposed")} size="sm" variant="ghost">
                          {t("impacts.undo")}
                          <span className="sr-only"> {i.controlRef}</span>
                        </ActionButton>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          </Section>
        </div>
        <div className="flex flex-col gap-6">
          {canManage && editable ? (
            <Section title={t("detail.actions")}>
              <div className="flex flex-col gap-3">
                <ActionButton action={analyseUpdateAction.bind(null, u.id)} variant={u.status === "registered" ? "default" : "outline"} pendingLabel={t("detail.analysing")}>
                  {u.status === "registered" ? t("detail.analyse") : t("detail.reanalyse")}
                </ActionButton>
                {u.status === "analysed" ? (
                  <>
                    <ActionButton action={submitUpdateAction.bind(null, u.id)} disabled={undecided > 0} confirmText={t("detail.submitConfirm")}>
                      {t("detail.submit")}
                    </ActionButton>
                    {undecided ? <p className="text-xs text-muted-foreground">{t("detail.undecided", { count: undecided })}</p> : null}
                  </>
                ) : null}
              </div>
            </Section>
          ) : null}
          <Section title={t("detail.details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("detail.issued"), date(u.issuedOn)],
                [t("detail.effective"), u.effectiveOn ? date(u.effectiveOn) : "—"],
                [t("detail.createdBy"), u.createdByName ? <bdi>{u.createdByName}</bdi> : "—"],
                [t("list.impacts"), t("list.impactsValue", { accepted: u.accepted, impacts: u.impacts, tasks: u.tasks })],
              ]}
            />
          </Section>
          {u.approval ? (
            <Section title={t("detail.approval")}>
              <ApprovalSteps request={u.approval} />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
