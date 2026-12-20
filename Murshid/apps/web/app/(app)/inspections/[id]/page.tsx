import { hasPermission, NotFoundError } from "@murshid/core";
import { getInspection, RATING_LABELS, type InspectionItemView } from "@murshid/core/inspection";
import { taskRef } from "@murshid/shared";
import { Alert, Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { proposeGapsAction, respondAction, scoreInspectionAction } from "@/app/(app)/inspections/actions";
import { ActionButton } from "@/components/action-button";
import { ApprovalSteps } from "@/components/approvals/steps";
import { ActionForm } from "@/components/itsm/action-form";
import { isId } from "@/components/itsm/labels";
import { BackLink, Facts, Section } from "@/components/itsm/parts";
import { GAP_STATUS_VARIANT, INSPECTION_STATUS_VARIANT, RATING_VARIANT, SEVERITY_VARIANT } from "@/components/reports/labels";
import { pageContext } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

const load = cache(async (id: string) => {
  const page = await pageContext();
  if (!isId(id)) notFound();
  try {
    return { ...page, inspection: await getInspection(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { inspection } = await load((await params).id);
  const text = await textPicker();
  return { title: `${inspection.ref} · ${text(inspection.scope)}` };
}

export default async function InspectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, inspection: r } = await load((await params).id);
  const t = await getTranslations("inspections");
  const format = await getFormatter();
  const text = await textPicker();
  const canRun = hasPermission(ctx, "inspection:run");
  const open = r.status === "in_progress";
  const pct = (v: number | null) => (v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 }));
  const byControl = new Map<string, InspectionItemView[]>();
  for (const i of r.itemsList) byControl.set(i.controlCode, [...(byControl.get(i.controlCode) ?? []), i]);
  const openGaps = r.gapsList.filter((g) => g.status === "open");

  return (
    <>
      <BackLink href="/inspections" label={t("title")} />
      <PageHeader
        title={
          <>
            <bdi className="font-mono">{r.ref}</bdi> · {text(r.scope)}
          </>
        }
        description={t("detail.subtitle")}
        actions={
          <span className="flex flex-wrap gap-2">
            <Badge variant={INSPECTION_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>
            {r.rating ? <Badge variant={RATING_VARIANT[r.rating]}>{text(RATING_LABELS[r.rating])}</Badge> : null}
          </span>
        }
      />
      <Alert className="mb-4">{t("disclaimer")}</Alert>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {r.summary ? (
            <Section title={t("detail.findings")}>
              <div className="flex flex-col gap-2 text-sm leading-7" dir="auto">
                {text(r.summary)
                  .split("\n")
                  .filter((p) => p.trim())
                  .map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t("detail.aiNote")}</p>
            </Section>
          ) : null}

          {r.gapsList.length ? (
            <Section title={t("gaps.title", { count: r.gapsList.length })}>
              <Table scrollLabel={t("gaps.title", { count: r.gapsList.length })}>
                <THead>
                  <tr>
                    <TH>{t("gaps.control")}</TH>
                    <TH>{t("gaps.gap")}</TH>
                    <TH>{t("gaps.severity")}</TH>
                    <TH>{t("gaps.status")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {r.gapsList.map((g) => (
                    <TR key={g.id}>
                      <TD>
                        <bdi className="font-mono text-xs">{g.controlCode}</bdi>
                      </TD>
                      <TD>
                        <div className="font-medium">{text(g.title)}</div>
                        <div className="text-xs text-muted-foreground">{text(g.recommendation)}</div>
                      </TD>
                      <TD>
                        <Badge variant={SEVERITY_VARIANT[g.severity]}>{t(`severity.${g.severity}`)}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={GAP_STATUS_VARIANT[g.status]}>{t(`gapStatus.${g.status}`)}</Badge>
                        {g.taskId && g.taskNumber ? (
                          <div className="mt-1 text-xs">
                            <Link href={`/tasks/${g.taskId}`} className="text-accent hover:underline">
                              <bdi>{taskRef(g.taskNumber)}</bdi>
                            </Link>
                          </div>
                        ) : null}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              {canRun && r.status === "scored" && openGaps.length ? (
                <div className="mt-4">
                  <ActionForm
                    action={proposeGapsAction.bind(null, r.id)}
                    submitLabel={t("gaps.propose")}
                    fields={[
                      {
                        name: "gapIds",
                        label: t("gaps.choose"),
                        type: "checkboxes",
                        hint: t("gaps.proposeHint"),
                        options: openGaps.map((g) => ({ value: g.id, label: `${g.controlCode} · ${text(g.title)}` })),
                      },
                    ]}
                  />
                </div>
              ) : null}
            </Section>
          ) : null}

          {[...byControl.entries()].map(([code, items]) => (
            <Section key={code} title={t("items.control", { code })}>
              <ol className="flex flex-col gap-5">
                {items.map((i, n) => (
                  <li key={i.id} className="flex flex-col gap-2 border-b border-border pb-4 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={i.kind === "evidence_request" ? "accent" : "muted"}>{t(`items.kind.${i.kind}`)}</Badge>
                      {i.score !== null ? <Badge variant={i.score >= 2 ? "success" : i.score === 1 ? "warning" : "destructive"}>{t("items.score", { score: i.score })}</Badge> : null}
                    </div>
                    <p className="text-sm font-medium" dir="auto" id={`item-${i.id}`}>
                      {n + 1}. {text(i.prompt)}
                    </p>
                    {open && canRun ? (
                      <ActionForm
                        action={respondAction.bind(null, i.id)}
                        submitLabel={t("items.save")}
                        successMessage={t("items.saved")}
                        fields={[
                          { name: "response", label: t("items.response"), type: "textarea", rows: 3, maxLength: 4000, defaultValue: i.response ?? "", dir: "auto" },
                          ...(r.candidates[i.controlId]?.length
                            ? [
                                {
                                  name: "evidenceIds",
                                  label: t("items.evidence"),
                                  type: "checkboxes" as const,
                                  defaultValue: i.evidence.map((e) => e.id).join(","),
                                  options: r.candidates[i.controlId]!.map((e) => ({ value: e.id, label: `${e.ref} · ${e.title}` })),
                                },
                              ]
                            : []),
                        ]}
                      />
                    ) : (
                      <div className="flex flex-col gap-1 text-sm">
                        <p dir="auto" className={i.response ? "" : "text-muted-foreground"}>
                          {i.response ?? t("items.noResponse")}
                        </p>
                        {i.evidence.length ? (
                          <p className="text-xs">
                            {t("items.attached")}{" "}
                            {i.evidence.map((e, k) => (
                              <span key={e.id}>
                                {k ? "، " : ""}
                                <Link href={`/evidence/${e.id}`} className="text-accent hover:underline">
                                  <bdi>{e.ref}</bdi>
                                </Link>
                              </span>
                            ))}
                          </p>
                        ) : null}
                        {i.finding ? <p className="text-xs text-muted-foreground">{text(i.finding)}</p> : null}
                      </div>
                    )}
                    {open && canRun && !r.candidates[i.controlId]?.length && i.kind === "evidence_request" ? (
                      <p className="text-xs text-muted-foreground">{t("items.noCandidates")}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </Section>
          ))}
        </div>

        <div className="flex flex-col gap-6">
          {open && canRun ? (
            <Section title={t("detail.score")}>
              <p className="mb-3 text-xs text-muted-foreground">{t("detail.scoreHint")}</p>
              <ActionButton action={scoreInspectionAction.bind(null, r.id)} confirmText={t("detail.scoreConfirm")} pendingLabel={t("detail.scoring")}>
                {t("detail.scoreSubmit")}
              </ActionButton>
            </Section>
          ) : null}
          <Section title={t("detail.details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("detail.readiness"), r.readiness !== null ? pct(r.readiness) : "—"],
                [t("list.answered"), t("list.answeredValue", { answered: r.answered, items: r.items })],
                [t("detail.startedBy"), r.startedByName ? <bdi>{r.startedByName}</bdi> : "—"],
                [t("detail.started"), format.dateTime(r.createdAt, { dateStyle: "medium", timeStyle: "short" })],
                [t("detail.scored"), r.scoredAt ? format.dateTime(r.scoredAt, { dateStyle: "medium", timeStyle: "short" }) : "—"],
              ]}
            />
          </Section>
          <Section title={t("detail.rubric")}>
            <ul className="flex list-disc flex-col gap-1 ps-5 text-xs text-muted-foreground">
              <li>{t("detail.rubric1")}</li>
              <li>{t("detail.rubric2")}</li>
              <li>{t("detail.rubric3")}</li>
            </ul>
          </Section>
          {r.approval ? (
            <Section title={t("detail.approval")}>
              <ApprovalSteps request={r.approval} />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
