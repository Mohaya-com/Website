import { hasPermission, NotFoundError } from "@murshid/core";
import { getIncident, itsmOptions, listProblems } from "@murshid/core/itsm";
import { INCIDENT_CATEGORIES, incidentTransition, RESOLUTION_CODES, type IncidentStatus } from "@murshid/shared";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { cache, type ReactNode } from "react";
import {
  assignIncidentAction,
  commentIncidentAction,
  declareMajorAction,
  linkProblemAction,
  majorUpdateAction,
  moveIncidentAction,
  pirAction,
  updateIncidentAction,
} from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { INCIDENT_STATUS_VARIANT, isId, PRIORITY_VARIANT, sourceName } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section, SlaClocks } from "@/components/itsm/parts";
import { pageContext } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  // Reporters see their own incidents; getIncident decides who may read this one.
  const page = await pageContext();
  if (!isId(id)) notFound();
  try {
    return { ...page, incident: await getIncident(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { incident } = await load((await params).id);
  return { title: `${incident.ref} · ${incident.title}` };
}

export default async function IncidentPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, incident: i } = await load((await params).id);
  const t = await getTranslations("itsm.incident");
  const tc = await getTranslations("itsm.common");
  const tp = await getTranslations("itsm.priority");
  const tl = await getTranslations("itsm.level");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const desk = hasPermission(ctx, "itsm.incident:manage");
  const open = ["new", "assigned", "in_progress", "on_hold"].includes(i.status);
  const [options, problems] = await Promise.all([
    desk ? itsmOptions(ctx) : null,
    desk && hasPermission(ctx, "itsm.problem:read") ? listProblems(ctx, { status: "open" }) : [],
  ]);
  const o = options ? formOptions(options, locale) : null;
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const rules = i.next.map((to) => ({ to, rule: incidentTransition(i.status, to as IncidentStatus) }));
  const needs = (key: "reason" | "resolution") => rules.filter((r) => r.rule?.[key]).map((r) => r.to);
  const canPir = desk && i.major && ["resolved", "closed"].includes(i.status);
  const source = sourceName(i.source);

  return (
    <>
      <BackLink href={desk || hasPermission(ctx, "itsm.incident:read") ? "/itsm/incidents" : "/itsm/portal"} label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums text-muted-foreground">{i.ref}</bdi>
            </span>
            <bdi>{i.title}</bdi>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={INCIDENT_STATUS_VARIANT[i.status]}>{t(`status.${i.status}`)}</Badge>
            <Badge variant={PRIORITY_VARIANT[i.priority]}>{tp(String(i.priority))}</Badge>
            {i.major ? <Badge variant="destructive">{t("major.badge")}</Badge> : null}
            {source ? <Badge variant="outline">{t("imported", { source })}</Badge> : null}
          </span>
        }
      />
      {source ? (
        <Alert tone="info" className="mb-4">
          {tc("readOnly", { source })}
          {i.externalKey ? (
            <span className="mt-1 block">
              {i.externalUrl ? (
                <a href={i.externalUrl} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
                  {tc("openExternal", { source })} <bdi className="font-mono">{i.externalKey}</bdi>
                </a>
              ) : (
                <bdi className="font-mono">{i.externalKey}</bdi>
              )}
            </span>
          ) : null}
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          {i.description ? (
            <Section title={tc("description")}>
              <p className="whitespace-pre-line text-sm" dir="auto">
                {i.description}
              </p>
            </Section>
          ) : null}

          {i.resolutionCode || i.resolutionNotes ? (
            <Section title={t("resolution.title")}>
              <p className="text-sm font-medium">{i.resolutionCode ? t(`resolution.${i.resolutionCode}`) : null}</p>
              {i.resolutionNotes ? (
                <p className="mt-1 whitespace-pre-line text-sm" dir="auto">
                  {i.resolutionNotes}
                </p>
              ) : null}
            </Section>
          ) : null}

          <Section title={tc("sla")}>
            <SlaClocks clocks={i.sla} />
          </Section>

          {i.pir ? (
            <Section title={t("pir.title")}>
              <Facts
                items={[
                  [t("pir.summary"), <span key="s" className="whitespace-pre-line" dir="auto">{i.pir.summary}</span>],
                  [t("pir.impact"), <span key="i" className="whitespace-pre-line" dir="auto">{i.pir.impact}</span>],
                  [t("pir.rootCause"), <span key="r" className="whitespace-pre-line" dir="auto">{i.pir.rootCause}</span>],
                  [t("pir.lessons"), i.pir.lessons ? <span key="l" className="whitespace-pre-line" dir="auto">{i.pir.lessons}</span> : "—"],
                ]}
              />
              <h3 className="mt-4 text-sm font-medium">{t("pir.timeline")}</h3>
              <ol className="mt-1 flex flex-col gap-1 text-sm">
                {i.pir.timeline.map((e, n) => (
                  <li key={n}>
                    <bdi className="tabular-nums text-muted-foreground">{e.at}</bdi> <bdi>{e.text}</bdi>
                  </li>
                ))}
              </ol>
              {i.pir.actions.length ? (
                <>
                  <h3 className="mt-4 text-sm font-medium">{t("pir.actions")}</h3>
                  <ul className="mt-1 list-disc ps-5 text-sm">
                    {i.pir.actions.map((a, n) => (
                      <li key={n}>
                        <bdi>{a.text}</bdi>
                        {a.due ? <span className="ms-2 text-xs text-muted-foreground tabular-nums">{a.due}</span> : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </Section>
          ) : null}

          {canPir && !i.pir ? (
            <Section title={t("pir.title")}>
              <p className="mb-3 text-sm text-muted-foreground">{t("pir.hint")}</p>
              <ActionForm
                action={pirAction.bind(null, i.id)}
                submitLabel={t("pir.save")}
                successMessage={tc("saved")}
                fields={[
                  { name: "summary", label: t("pir.summary"), type: "textarea", required: true, rows: 3, maxLength: 4000 },
                  { name: "impact", label: t("pir.impact"), type: "textarea", required: true, rows: 3, maxLength: 4000 },
                  { name: "timeline", label: t("pir.timeline"), type: "textarea", required: true, rows: 5, hint: t("pir.timelineHint") },
                  { name: "rootCause", label: t("pir.rootCause"), type: "textarea", required: true, rows: 3, maxLength: 4000 },
                  { name: "actions", label: t("pir.actions"), type: "textarea", rows: 4, hint: t("pir.actionsHint") },
                  { name: "lessons", label: t("pir.lessons"), type: "textarea", rows: 3, maxLength: 4000 },
                  { name: "openProblem", label: t("pir.openProblem"), type: "checkbox", defaultValue: "true", hint: t("pir.openProblemHint") },
                ]}
              />
            </Section>
          ) : null}

          <Section title={tc("history")}>
            <div className="flex flex-col gap-4">
              <ActivityFeed items={i.activity} />
              {!["closed", "cancelled"].includes(i.status) ? (
                <Panel title={tc("addComment")}>
                  <ActionForm
                    action={commentIncidentAction.bind(null, i.id)}
                    submitLabel={tc("send")}
                    resetOnSuccess
                    fields={[
                      { name: "body", label: tc("commentBody"), type: "textarea", required: true, rows: 3, maxLength: 8000 },
                      ...(desk ? [{ name: "internal", label: tc("internal"), type: "checkbox" as const, hint: tc("internalHint") }] : []),
                    ]}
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
                [tc("category"), t(`category.${i.category}`)],
                [t("form.channel"), t(`channel.${i.channel}`)],
                [t("form.impact"), tl(String(i.impact))],
                [t("form.urgency"), tl(String(i.urgency))],
                [t("form.caller"), i.caller ? <bdi>{i.caller.name}</bdi> : "—"],
                [tc("group"), i.group ? `${text(i.group.name) || i.group.code}` : "—"],
                [tc("assignee"), i.assignee ? <bdi>{i.assignee.name}</bdi> : tc("unassigned")],
                [tc("service"), i.service ? <Link href={`/itsm/cmdb/${i.service.id}`} className="text-accent hover:underline"><bdi>{i.service.name}</bdi></Link> : "—"],
                [t("cis"), i.cis.length ? i.cis.map((c) => c.name).join("، ") : "—"],
                [t("problem"), i.problem ? <Link href={`/itsm/problems/${i.problem.id}`} className="text-accent hover:underline"><bdi>{i.problem.ref}</bdi></Link> : "—"],
                [t("causedBy"), i.causedByChange ? <Link href={`/itsm/changes/${i.causedByChange.id}`} className="text-accent hover:underline"><bdi>{i.causedByChange.ref}</bdi></Link> : "—"],
                [tc("opened"), when(i.openedAt)],
                [t("responded"), when(i.respondedAt)],
                [t("resolved"), when(i.resolvedAt)],
                [t("closed"), when(i.closedAt)],
                ...(i.major ? ([[t("major.manager"), i.majorManager ? <bdi>{i.majorManager.name}</bdi> : "—"]] as Array<[string, ReactNode]>) : []),
              ]}
            />
          </Section>

          {i.next.length ? (
            <Section title={tc("move")}>
              <ActionForm
                action={moveIncidentAction.bind(null, i.id)}
                submitLabel={tc("moveSubmit")}
                fields={[
                  { name: "to", label: tc("moveTo"), type: "select", options: i.next.map((s) => ({ value: s, label: t(`status.${s}`) })) },
                  { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: tc("reasonHint"), showWhen: { field: "to", values: needs("reason") } },
                  { name: "resolutionCode", label: t("resolution.code"), type: "select", options: enumOptions(RESOLUTION_CODES, (k) => t(`resolution.${k}`)), showWhen: { field: "to", values: needs("resolution") } },
                  { name: "resolutionNotes", label: t("resolution.notes"), type: "textarea", rows: 3, showWhen: { field: "to", values: needs("resolution") } },
                ]}
              />
            </Section>
          ) : null}

          {o && i.canManage && open ? (
            <Section title={tc("assign")}>
              <ActionForm
                action={assignIncidentAction.bind(null, i.id)}
                submitLabel={tc("assignSubmit")}
                fields={[
                  { name: "groupId", label: tc("group"), type: "select", emptyOption: tc("noneOption"), options: o.groups, defaultValue: i.group?.id ?? "" },
                  { name: "assigneeId", label: tc("assignee"), type: "select", emptyOption: tc("unassigned"), options: o.people, defaultValue: i.assignee?.id ?? "", filterBy: { field: "groupId", map: o.members } },
                ]}
              />
            </Section>
          ) : null}

          {o && i.canManage && open ? (
            <Section title={t("more")}>
              <div className="flex flex-col gap-3">
                <Panel title={tc("edit")}>
                  <ActionForm
                    action={updateIncidentAction.bind(null, i.id)}
                    submitLabel={tc("save")}
                    successMessage={tc("saved")}
                    fields={[
                      { name: "title", label: t("form.title"), type: "text", required: true, defaultValue: i.title, minLength: 3, maxLength: 300 },
                      { name: "description", label: t("form.description"), type: "textarea", defaultValue: i.description ?? "" },
                      { name: "category", label: t("form.category"), type: "select", options: enumOptions(INCIDENT_CATEGORIES, (k) => t(`category.${k}`)), defaultValue: i.category },
                      { name: "impact", label: t("form.impact"), type: "select", options: enumOptions([1, 2, 3], (k) => tl(k)), defaultValue: String(i.impact) },
                      { name: "urgency", label: t("form.urgency"), type: "select", options: enumOptions([1, 2, 3], (k) => tl(k)), defaultValue: String(i.urgency) },
                      { name: "serviceId", label: t("form.service"), type: "select", emptyOption: tc("noneOption"), options: o.services, defaultValue: i.service?.id ?? "" },
                    ]}
                  />
                </Panel>
                {!i.major ? (
                  <Panel title={t("major.declare")}>
                    <p className="mb-3 text-sm text-muted-foreground">{t("major.hint")}</p>
                    <ActionForm
                      action={declareMajorAction.bind(null, i.id)}
                      submitLabel={t("major.declare")}
                      variant="destructive"
                      fields={[
                        { name: "reason", label: tc("reason"), type: "textarea", required: true, rows: 2, minLength: 10, hint: tc("reasonHint") },
                        { name: "managerId", label: t("major.manager"), type: "select", emptyOption: t("major.me"), options: o.people },
                      ]}
                    />
                  </Panel>
                ) : (
                  <Panel title={t("major.update")}>
                    <ActionForm
                      action={majorUpdateAction.bind(null, i.id)}
                      submitLabel={tc("send")}
                      resetOnSuccess
                      fields={[{ name: "body", label: t("major.updateBody"), type: "textarea", required: true, rows: 3, hint: t("major.updateHint") }]}
                    />
                  </Panel>
                )}
              </div>
            </Section>
          ) : null}

          {desk && problems.length + (i.problem ? 1 : 0) > 0 ? (
            <Section title={t("problem")}>
              <ActionForm
                action={linkProblemAction.bind(null, i.id)}
                submitLabel={t("linkProblem")}
                fields={[
                  {
                    name: "problemId",
                    label: t("problem"),
                    type: "select",
                    emptyOption: tc("noneOption"),
                    defaultValue: i.problem?.id ?? "",
                    options: [
                      ...(i.problem && !problems.some((p) => p.id === i.problem!.id) ? [{ value: i.problem.id, label: `${i.problem.ref} ${i.problem.title}` }] : []),
                      ...problems.map((p) => ({ value: p.id, label: `${p.ref} ${p.title}` })),
                    ],
                  },
                ]}
              />
            </Section>
          ) : null}

          {i.articles.length ? (
            <Section title={t("articles")}>
              <ul className="flex flex-col gap-1 text-sm">
                {i.articles.map((a) => (
                  <li key={a.id}>
                    <Link href={`/itsm/kb/${a.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{a.ref}</bdi>
                      </span>
                      <bdi>{a.title}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {hasPermission(ctx, "itsm.incident:read") ? (
            <Section title={tc("controls")}>
              <p className="mb-2 text-xs text-muted-foreground">{tc("controlsHint")}</p>
              <ControlTags tags={i.tags} />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
