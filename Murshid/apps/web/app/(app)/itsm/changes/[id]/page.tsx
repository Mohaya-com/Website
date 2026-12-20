import { hasPermission, NotFoundError } from "@murshid/core";
import { CHANGE_CATEGORIES, getChange, itsmOptions, listCis, listReleases } from "@murshid/core/itsm";
import { CHANGE_OUTCOMES, changeTransition, RISK_MAX_SCORE } from "@murshid/shared";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import {
  changeReviewAction,
  commentChangeAction,
  decideChangeAction,
  moveChangeAction,
  securityReviewAction,
  setChangeReleaseAction,
  updateChangeAction,
} from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { changeFieldSpecs } from "@/components/itsm/change-fields";
import { CHANGE_STATUS_VARIANT, isId, RISK_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.change:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, change: await getChange(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { change } = await load((await params).id);
  return { title: `${change.ref} · ${change.title}` };
}

function Block({ title, body }: { title: string; body: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="whitespace-pre-line text-sm" dir="auto">
        {body || "—"}
      </p>
    </div>
  );
}

export default async function ChangePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, change: c } = await load((await params).id);
  const t = await getTranslations("itsm.change");
  const tc = await getTranslations("itsm.common");
  const tci = await getTranslations("itsm.cmdb");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const manage = hasPermission(ctx, "itsm.change:manage");
  const [options, releases, cis] = await Promise.all([
    c.can.edit ? itsmOptions(ctx) : null,
    c.can.edit || manage ? listReleases(ctx) : [],
    c.can.edit && hasPermission(ctx, "itsm.cmdb:read") ? listCis(ctx, { pageSize: 200 }) : { items: [], total: 0 },
  ]);
  const o = options ? formOptions(options, locale) : null;
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const rules = c.next.map((to) => ({ to, rule: changeTransition(c.type, c.status, to) }));
  const needs = (key: "reason" | "outcome") => rules.filter((r) => r.rule?.[key]).map((r) => r.to);
  const conflicts = c.conflicts && (c.conflicts.overlaps.length || c.conflicts.freezes.length) ? c.conflicts : null;
  const approved = c.approvals.filter((a) => a.decision === "approve").length;
  const openRelease = !["closed", "cancelled", "rejected"].includes(c.status);

  return (
    <>
      <BackLink href="/itsm/changes" label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums text-muted-foreground">{c.ref}</bdi>
            </span>
            <bdi>{c.title}</bdi>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={CHANGE_STATUS_VARIANT[c.status]}>{t(`status.${c.status}`)}</Badge>
            <Badge variant={c.type === "emergency" ? "destructive" : "outline"}>{t(`type.${c.type}`)}</Badge>
            <Badge variant={RISK_VARIANT[c.riskLevel]}>{t("risk.badge", { level: t(`risk.${c.riskLevel}`) })}</Badge>
            {c.outcome ? <Badge variant={c.outcome === "successful" ? "success" : c.outcome === "successful_with_issues" ? "warning" : "destructive"}>{t(`outcome.${c.outcome}`)}</Badge> : null}
          </span>
        }
      />

      {conflicts ? (
        <Alert tone="warning" title={t("conflicts.title")} className="mb-4">
          <ul className="mt-1 flex flex-col gap-1">
            {conflicts.overlaps.map((x) => (
              <li key={x.id}>
                {t("conflicts.overlap")}{" "}
                <Link href={`/itsm/changes/${x.id}`} className="underline">
                  <bdi>{x.ref}</bdi>
                </Link>{" "}
                <bdi>{x.title}</bdi> ({when(x.start)} – {when(x.end)})
              </li>
            ))}
            {conflicts.freezes.map((x) => (
              <li key={x.id}>
                {t("conflicts.freeze")} <bdi>{text(x.name)}</bdi> ({when(x.start)} – {when(x.end)})
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={tc("description")}>
            <div className="flex flex-col gap-4">
              {c.description ? (
                <p className="whitespace-pre-line text-sm" dir="auto">
                  {c.description}
                </p>
              ) : null}
              <Block title={t("form.justification")} body={c.justification} />
              <Block title={t("form.impact")} body={c.impactAssessment} />
            </div>
          </Section>

          <Section title={t("plans")}>
            <div className="flex flex-col gap-4">
              <Block title={t("form.implementationPlan")} body={c.implementationPlan} />
              <Block title={t("form.testPlan")} body={c.testPlan} />
              <Block title={t("form.rollbackPlan")} body={c.rollbackPlan} />
            </div>
          </Section>

          {c.type !== "standard" ? (
            <Section title={t("risk.title")}>
              <p className="mb-3 text-sm">{t("risk.score", { score: c.riskScore, max: RISK_MAX_SCORE, level: t(`risk.${c.riskLevel}`) })}</p>
              <Facts
                items={Object.entries(c.riskAnswers).map(([k, v]) => [t(`riskQuestion.${k}.label`), t(`riskQuestion.${k}.${v}`)] as [string, string])}
              />
            </Section>
          ) : null}

          {c.type !== "standard" ? (
            <Section title={t("approvals.title")}>
              <p className="mb-3 text-sm text-muted-foreground">{t("approvals.progress", { approved, needed: c.approvalsNeeded })}</p>
              {c.approvals.length ? (
                <ul className="flex flex-col gap-2 text-sm">
                  {c.approvals.map((a, n) => (
                    <li key={n} className="flex flex-wrap items-baseline gap-2">
                      <Badge variant={a.decision === "approve" ? "success" : a.decision === "reject" ? "destructive" : "muted"}>{t(`approvals.decision.${a.decision}`)}</Badge>
                      <bdi>{a.approverName}</bdi>
                      <span className="text-xs text-muted-foreground">{when(a.at)}</span>
                      {a.reason ? (
                        <span className="basis-full text-muted-foreground" dir="auto">
                          {a.reason}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{t("approvals.none")}</p>
              )}
              {c.can.vote ? (
                <div className="mt-4">
                  <Panel title={t("approvals.vote")} open>
                    <ActionForm
                      action={decideChangeAction.bind(null, c.id)}
                      submitLabel={t("approvals.submit")}
                      fields={[
                        { name: "decision", label: t("approvals.decisionLabel"), type: "select", options: enumOptions(["approve", "reject", "abstain"], (k) => t(`approvals.decision.${k}`)) },
                        { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: t("approvals.reasonHint") },
                        ...(c.meetings.length
                          ? [{ name: "meetingId", label: t("approvals.meeting"), type: "select" as const, emptyOption: t("approvals.noMeeting"), options: c.meetings.map((m) => ({ value: m.id, label: `${m.ref} · ${when(m.scheduledAt)}` })) }]
                          : []),
                      ]}
                    />
                  </Panel>
                </div>
              ) : null}
            </Section>
          ) : null}

          {c.security.required ? (
            <Section title={t("security.title")}>
              <Facts
                items={[
                  [tc("status"), t(`security.status.${c.security.status ?? "pending"}`)],
                  [t("security.reviewer"), c.security.reviewerName ? <bdi>{c.security.reviewerName}</bdi> : "—"],
                  [t("security.reviewedAt"), when(c.security.reviewedAt)],
                  [t("security.notes"), c.security.notes ? <span className="whitespace-pre-line" dir="auto">{c.security.notes}</span> : "—"],
                ]}
              />
              {c.can.securityReview ? (
                <div className="mt-4">
                  <Panel title={t("security.review")} open>
                    <ActionForm
                      action={securityReviewAction.bind(null, c.id)}
                      submitLabel={t("security.submit")}
                      fields={[
                        { name: "decision", label: t("approvals.decisionLabel"), type: "select", options: enumOptions(["approve", "reject"], (k) => t(`approvals.decision.${k}`)) },
                        { name: "notes", label: t("security.notes"), type: "textarea", required: true, rows: 3 },
                      ]}
                    />
                  </Panel>
                </div>
              ) : null}
            </Section>
          ) : null}

          {c.pir || c.can.review ? (
            <Section title={t("pir.title")}>
              {c.pir ? (
                <Facts
                  items={[
                    [t("pir.objectivesMet"), c.pir.objectivesMet ? tc("yes") : tc("no")],
                    [t("pir.incidentsCaused"), String(c.pir.incidentsCaused)],
                    [t("pir.notes"), <span key="n" className="whitespace-pre-line" dir="auto">{c.pir.notes}</span>],
                  ]}
                />
              ) : null}
              {c.can.review ? (
                <div className={c.pir ? "mt-4" : undefined}>
                  <ActionForm
                    action={changeReviewAction.bind(null, c.id)}
                    submitLabel={tc("save")}
                    successMessage={tc("saved")}
                    fields={[
                      { name: "objectivesMet", label: t("pir.objectivesMet"), type: "checkbox", defaultValue: c.pir ? String(c.pir.objectivesMet) : "true" },
                      { name: "incidentsCaused", label: t("pir.incidentsCaused"), type: "number", min: 0, max: 1000, defaultValue: String(c.pir?.incidentsCaused ?? c.causedIncidents.length) },
                      { name: "notes", label: t("pir.notes"), type: "textarea", required: true, rows: 3, defaultValue: c.pir?.notes ?? "" },
                    ]}
                  />
                </div>
              ) : null}
            </Section>
          ) : null}

          {c.can.edit && o ? (
            <Section title={tc("edit")}>
              <Panel title={t("editHint")}>
                <ActionForm
                  action={updateChangeAction.bind(null, c.id)}
                  submitLabel={tc("save")}
                  successMessage={tc("saved")}
                  columns={2}
                  fields={changeFieldSpecs({ t, tc, tci, categories: CHANGE_CATEGORIES, ...o, releases, cis: cis.items, timeZone: ctx.settings.timeZone, current: c })}
                />
              </Panel>
            </Section>
          ) : null}

          <Section title={tc("history")}>
            <div className="flex flex-col gap-4">
              <ActivityFeed items={c.activity} />
              {!["closed", "cancelled", "rejected"].includes(c.status) ? (
                <Panel title={tc("addComment")}>
                  <ActionForm
                    action={commentChangeAction.bind(null, c.id)}
                    submitLabel={tc("send")}
                    resetOnSuccess
                    fields={[{ name: "body", label: tc("commentBody"), type: "textarea", required: true, rows: 3, maxLength: 8000 }]}
                  />
                </Panel>
              ) : null}
            </div>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [tc("category"), t(`category.${c.category}`)],
                [tc("requester"), <bdi key="r">{c.requester.name}</bdi>],
                [t("implementer"), c.implementer ? <bdi>{c.implementer.name}</bdi> : "—"],
                [t("changeManager"), c.changeManager ? <bdi>{c.changeManager.name}</bdi> : "—"],
                [tc("group"), c.group ? text(c.group.name) : "—"],
                [tc("service"), c.service ? <Link href={`/itsm/cmdb/${c.service.id}`} className="text-accent hover:underline"><bdi>{c.service.name}</bdi></Link> : "—"],
                [t("template"), c.template ? `${c.template.code} · ${text(c.template.name)}` : "—"],
                [t("release"), c.release ? <Link href="/itsm/releases" className="text-accent hover:underline"><bdi>{`${c.release.ref} · ${c.release.name}`}</bdi></Link> : "—"],
                [t("plannedStart"), when(c.plannedStart)],
                [t("plannedEnd"), when(c.plannedEnd)],
                [t("actualStart"), when(c.actualStart)],
                [t("actualEnd"), when(c.actualEnd)],
              ]}
            />
          </Section>

          {c.next.length ? (
            <Section title={tc("move")}>
              <ActionForm
                action={moveChangeAction.bind(null, c.id)}
                submitLabel={tc("moveSubmit")}
                fields={[
                  { name: "to", label: tc("moveTo"), type: "select", options: c.next.map((s) => ({ value: s, label: t(`status.${s}`) })) },
                  { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: tc("reasonHint"), showWhen: { field: "to", values: needs("reason") } },
                  { name: "outcome", label: t("outcome.label"), type: "select", options: enumOptions(CHANGE_OUTCOMES, (k) => t(`outcome.${k}`)), showWhen: { field: "to", values: needs("outcome") } },
                ]}
              />
              <p className="mt-2 text-xs text-muted-foreground">{t("moveHint")}</p>
            </Section>
          ) : null}

          <Section title={t("cisTitle")}>
            {c.cis.length ? (
              <ul className="flex flex-col gap-1 text-sm">
                {c.cis.map((x) => (
                  <li key={x.id}>
                    <Link href={`/itsm/cmdb/${x.id}`} className="text-accent hover:underline">
                      <bdi>{x.name}</bdi>
                    </Link>{" "}
                    <span className="text-xs text-muted-foreground">({tci(`class.${x.ciClass}`)})</span>
                    {x.securityRelevant ? (
                      <span className="ms-1">
                        <Badge variant="warning">{t("securityRelevant")}</Badge>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noCis")}</p>
            )}
          </Section>

          {c.meetings.length ? (
            <Section title={t("meetings")}>
              <ul className="flex flex-col gap-1 text-sm">
                {c.meetings.map((m) => (
                  <li key={m.id}>
                    <Link href={`/itsm/cab/${m.id}`} className="text-accent hover:underline">
                      <bdi>{m.ref}</bdi>
                    </Link>{" "}
                    <span className="text-muted-foreground">{when(m.scheduledAt)}</span>
                    {m.outcome ? <span className="ms-1 text-xs">({t(`agendaOutcome.${m.outcome}`)})</span> : null}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {c.causedIncidents.length ? (
            <Section title={t("causedIncidents")}>
              <ul className="flex flex-col gap-1 text-sm">
                {c.causedIncidents.map((i) => (
                  <li key={i.id}>
                    <Link href={`/itsm/incidents/${i.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{i.ref}</bdi>
                      </span>
                      <bdi>{i.title}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {manage && openRelease && !c.can.edit && releases.length ? (
            <Section title={t("release")}>
              <ActionForm
                action={setChangeReleaseAction.bind(null, c.id)}
                submitLabel={tc("save")}
                successMessage={tc("saved")}
                fields={[
                  {
                    name: "releaseId",
                    label: t("release"),
                    type: "select",
                    emptyOption: tc("noneOption"),
                    defaultValue: c.release?.id ?? "",
                    options: releases
                      .filter((r) => r.status === "planned" || r.status === "in_progress" || r.id === c.release?.id)
                      .map((r) => ({ value: r.id, label: `${r.ref} · ${r.name} ${r.version}` })),
                  },
                ]}
              />
            </Section>
          ) : null}

          <Section title={tc("controls")}>
            <p className="mb-2 text-xs text-muted-foreground">{tc("controlsHint")}</p>
            <ControlTags tags={c.tags} />
          </Section>
        </div>
      </div>
    </>
  );
}
