import { NotFoundError } from "@murshid/core";
import { getProblem, itsmOptions } from "@murshid/core/itsm";
import { problemTransition, type ProblemStatus } from "@murshid/shared";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { moveProblemAction, publishKnownErrorAction, updateKnownErrorAction, updateProblemAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { INCIDENT_STATUS_VARIANT, isId, PRIORITY_VARIANT, PROBLEM_STATUS_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.problem:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, problem: await getProblem(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { problem } = await load((await params).id);
  return { title: `${problem.ref} · ${problem.title}` };
}

export default async function ProblemPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, problem: p } = await load((await params).id);
  const t = await getTranslations("itsm.problem");
  const ti = await getTranslations("itsm.incident");
  const tc = await getTranslations("itsm.common");
  const tp = await getTranslations("itsm.priority");
  const format = await getFormatter();
  const text = await textPicker();
  const o = p.canManage ? formOptions(await itsmOptions(ctx), await currentLocale()) : null;
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium" }) : "—");
  const rules = p.next.map((to) => ({ to, rule: problemTransition(p.status, to as ProblemStatus) }));
  const needs = (key: "reason" | "workaround" | "rootCause") => rules.filter((r) => r.rule?.[key]).map((r) => r.to);
  const whys = p.rca?.method === "five_whys" ? p.rca.whys : [];

  return (
    <>
      <BackLink href="/itsm/problems" label={tc("back")} />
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
            <Badge variant={PROBLEM_STATUS_VARIANT[p.status]}>{t(`status.${p.status}`)}</Badge>
            <Badge variant={PRIORITY_VARIANT[p.priority]}>{tp(String(p.priority))}</Badge>
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          {p.description ? (
            <Section title={tc("description")}>
              <p className="whitespace-pre-line text-sm" dir="auto">
                {p.description}
              </p>
            </Section>
          ) : null}

          <Section title={t("analysis.title")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("analysis.whys"), whys.length ? <ol key="w" className="list-decimal ps-5">{whys.map((w, n) => <li key={n} dir="auto">{w}</li>)}</ol> : "—"],
                [t("analysis.rootCause"), p.rootCause ? <span key="r" className="whitespace-pre-line" dir="auto">{p.rootCause}</span> : "—"],
                [t("analysis.workaround"), p.workaround ? <span key="k" className="whitespace-pre-line" dir="auto">{p.workaround}</span> : "—"],
                [t("analysis.fix"), p.fixChange ? <Link key="f" href={`/itsm/changes/${p.fixChange.id}`} className="text-accent hover:underline"><bdi>{p.fixChange.ref}</bdi> <bdi>{p.fixChange.title}</bdi></Link> : "—"],
              ]}
            />
            {o ? (
              <div className="mt-4">
                <Panel title={t("analysis.edit")}>
                  <ActionForm
                    action={updateProblemAction.bind(null, p.id)}
                    submitLabel={tc("save")}
                    successMessage={tc("saved")}
                    columns={2}
                    fields={[
                      { name: "priority", label: tc("priority"), type: "select", options: enumOptions([1, 2, 3, 4], (k) => tp(k)), defaultValue: String(p.priority) },
                      { name: "groupId", label: tc("group"), type: "select", emptyOption: tc("noneOption"), options: o.groups, defaultValue: p.group?.id ?? "" },
                      { name: "assigneeId", label: tc("assignee"), type: "select", emptyOption: tc("unassigned"), options: o.people, defaultValue: p.assignee?.id ?? "", filterBy: { field: "groupId", map: o.members } },
                      { name: "whys", label: t("analysis.whys"), type: "textarea", rows: 5, defaultValue: whys.join("\n"), hint: t("analysis.whysHint") },
                      { name: "rootCause", label: t("analysis.rootCause"), type: "textarea", rows: 3, defaultValue: p.rootCause ?? "" },
                      { name: "workaround", label: t("analysis.workaround"), type: "textarea", rows: 3, defaultValue: p.workaround ?? "" },
                    ]}
                  />
                </Panel>
              </div>
            ) : null}
          </Section>

          <Section title={t("knownErrors.title")}>
            {p.knownErrors.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("knownErrors.none")}</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {p.knownErrors.map((ke) => (
                  <li key={ke.id} className="rounded-md border border-border p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <bdi className="tabular-nums text-muted-foreground">{ke.ref}</bdi>
                      <span className="font-medium" dir="auto">
                        {ke.title}
                      </span>
                      <Badge variant={ke.status === "published" ? "success" : ke.status === "retired" ? "outline" : "muted"}>{t(`knownErrors.status.${ke.status}`)}</Badge>
                      {ke.articleId ? (
                        <Link href={`/itsm/kb/${ke.articleId}`} className="text-accent hover:underline">
                          {t("knownErrors.article")}
                        </Link>
                      ) : null}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">{t("knownErrors.symptoms")}</p>
                    <p className="whitespace-pre-line" dir="auto">
                      {ke.symptoms}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">{t("analysis.workaround")}</p>
                    <p className="whitespace-pre-line" dir="auto">
                      {ke.workaround}
                    </p>
                    {p.canManage && ke.status === "draft" ? (
                      <div className="mt-3 flex flex-col gap-3">
                        <Panel title={tc("edit")}>
                          <ActionForm
                            action={updateKnownErrorAction.bind(null, ke.id)}
                            submitLabel={tc("save")}
                            fields={[
                              { name: "title", label: tc("title"), type: "text", required: true, defaultValue: ke.title },
                              { name: "symptoms", label: t("knownErrors.symptoms"), type: "textarea", required: true, defaultValue: ke.symptoms },
                              { name: "workaround", label: t("analysis.workaround"), type: "textarea", required: true, defaultValue: ke.workaround },
                            ]}
                          />
                        </Panel>
                        <ActionButton action={publishKnownErrorAction.bind(null, ke.id)} variant="accent">
                          {t("knownErrors.publish")}
                        </ActionButton>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={t("incidents")}>
            {p.incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noIncidents")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {p.incidents.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2">
                    <Link href={`/itsm/incidents/${i.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{i.ref}</bdi>
                      </span>
                      <bdi>{i.title}</bdi>
                    </Link>
                    <Badge variant={PRIORITY_VARIANT[i.priority]}>{tp(String(i.priority))}</Badge>
                    <Badge variant={INCIDENT_STATUS_VARIANT[i.status]}>{ti(`status.${i.status}`)}</Badge>
                    <span className="text-xs text-muted-foreground">{when(i.openedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={tc("history")}>
            <ActivityFeed items={p.activity} />
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [tc("group"), p.group ? text(p.group.name) : "—"],
                [tc("assignee"), p.assignee ? <bdi>{p.assignee.name}</bdi> : tc("unassigned")],
                [tc("opened"), when(p.openedAt)],
                [t("resolved"), when(p.resolvedAt)],
              ]}
            />
          </Section>
          {p.canManage && p.next.length ? (
            <Section title={tc("move")}>
              <ActionForm
                action={moveProblemAction.bind(null, p.id)}
                submitLabel={tc("moveSubmit")}
                fields={[
                  { name: "to", label: tc("moveTo"), type: "select", options: p.next.map((s) => ({ value: s, label: t(`status.${s}`) })) },
                  { name: "workaround", label: t("analysis.workaround"), type: "textarea", rows: 3, defaultValue: p.workaround ?? "", showWhen: { field: "to", values: needs("workaround") } },
                  { name: "rootCause", label: t("analysis.rootCause"), type: "textarea", rows: 3, defaultValue: p.rootCause ?? "", showWhen: { field: "to", values: needs("rootCause") } },
                  { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: tc("reasonHint"), showWhen: { field: "to", values: needs("reason") } },
                ]}
              />
            </Section>
          ) : null}
          <Section title={tc("controls")}>
            <ControlTags tags={p.tags} />
          </Section>
        </div>
      </div>
    </>
  );
}
