import { NotFoundError } from "@murshid/core";
import { getMeeting, listChanges } from "@murshid/core/itsm";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { cancelMeetingAction, publishMinutesAction, updateAgendaAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { CHANGE_STATUS_VARIANT, isId, RISK_VARIANT } from "@/components/itsm/labels";
import { BackLink, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.change:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, meeting: await getMeeting(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { meeting } = await load((await params).id);
  return { title: meeting.ref };
}

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, meeting: m } = await load((await params).id);
  const t = await getTranslations("itsm.cab");
  const tc = await getTranslations("itsm.common");
  const tch = await getTranslations("itsm.change");
  const format = await getFormatter();
  const text = await textPicker();
  const planned = m.status === "planned";
  const candidates = m.canManage && planned ? (await listChanges(ctx, { status: "open" })).filter((c) => ["submitted", "assessment", "cab_review"].includes(c.status) && !m.agenda.some((a) => a.changeId === c.id)) : [];
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const open = m.agenda.filter((a) => !a.outcome);

  return (
    <>
      <BackLink href="/itsm/cab" label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums">{m.ref}</bdi>
            </span>
            {text(m.groupName)}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={planned ? "accent" : m.status === "held" ? "success" : "muted"}>{t(`status.${m.status}`)}</Badge>
            {m.emergency ? <Badge variant="destructive">{t("emergency")}</Badge> : null}
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("agenda")}>
            {m.agenda.length ? (
              <Table scrollLabel={t("agenda")}>
                <THead>
                  <tr>
                    <TH>{tc("ref")}</TH>
                    <TH>{tc("title")}</TH>
                    <TH>{tch("risk.label")}</TH>
                    <TH>{tc("status")}</TH>
                    <TH>{t("votes")}</TH>
                    <TH>{t("outcome")}</TH>
                  </tr>
                </THead>
                <TBody>
                  {m.agenda.map((a) => (
                    <TR key={a.changeId}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/itsm/changes/${a.changeId}`} className="text-accent hover:underline">
                          <bdi className="tabular-nums">{a.ref}</bdi>
                        </Link>
                      </TD>
                      <TD>
                        <bdi>{a.title}</bdi>
                        {a.notes ? (
                          <p className="text-xs text-muted-foreground" dir="auto">
                            {a.notes}
                          </p>
                        ) : null}
                      </TD>
                      <TD>
                        <Badge variant={RISK_VARIANT[a.riskLevel]}>{tch(`risk.${a.riskLevel}`)}</Badge>
                      </TD>
                      <TD>
                        <Badge variant={CHANGE_STATUS_VARIANT[a.status]}>{tch(`status.${a.status}`)}</Badge>
                      </TD>
                      <TD className="text-sm">
                        {a.votes.length ? (
                          <ul className="flex flex-col gap-0.5">
                            {a.votes.map((v, n) => (
                              <li key={n}>
                                <bdi>{v.name}</bdi>: {tch(`approvals.decision.${v.decision}`)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          "—"
                        )}
                      </TD>
                      <TD className="text-sm">{a.outcome ? tch(`agendaOutcome.${a.outcome}`) : t("pending")}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">{t("emptyAgenda")}</p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">{t("voteHint")}</p>
          </Section>

          {m.minutes ? (
            <Section title={t("minutes")}>
              <p className="mb-2 text-xs text-muted-foreground">{t("publishedAt", { at: when(m.minutesPublishedAt) })}</p>
              <p className="whitespace-pre-line text-sm" dir="auto">
                {m.minutes}
              </p>
            </Section>
          ) : null}

          {m.canManage && m.status !== "cancelled" ? (
            <Section title={m.minutes ? t("updateMinutes") : t("publishMinutes")}>
              <ActionForm
                action={publishMinutesAction.bind(null, m.id)}
                submitLabel={t("publishSubmit")}
                successMessage={tc("saved")}
                fields={[
                  {
                    name: "attendees",
                    label: t("attendees"),
                    type: "checkboxes",
                    options: m.members.map((p) => ({ value: p.id, label: p.name })),
                    defaultValue: m.members.filter((p) => p.attended).map((p) => p.id).join(","),
                  },
                  { name: "minutes", label: t("minutes"), type: "textarea", required: true, rows: 6, defaultValue: m.minutes ?? "", maxLength: 20000 },
                  ...(open.length
                    ? [
                        {
                          name: "deferred",
                          label: t("deferred"),
                          type: "checkboxes" as const,
                          options: open.map((a) => ({ value: a.changeId, label: `${a.ref} · ${a.title}` })),
                          hint: t("deferredHint"),
                        },
                      ]
                    : []),
                ]}
              />
            </Section>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [t("scheduledAt"), when(m.scheduledAt)],
                [t("duration"), t("minutesValue", { minutes: m.durationMinutes })],
                [t("location"), m.location ? <bdi>{m.location}</bdi> : "—"],
                [t("chair"), m.chairName ? <bdi>{m.chairName}</bdi> : "—"],
              ]}
            />
          </Section>
          <Section title={t("members")}>
            <ul className="flex flex-col gap-1 text-sm">
              {m.members.map((p) => (
                <li key={p.id} className="flex items-center gap-2">
                  <bdi>{p.name}</bdi>
                  {m.status === "held" ? <Badge variant={p.attended ? "success" : "muted"}>{p.attended ? t("attended") : t("absent")}</Badge> : null}
                </li>
              ))}
            </ul>
          </Section>
          {m.canManage && planned ? (
            <Section title={t("editAgenda")}>
              <div className="flex flex-col gap-3">
                {candidates.length ? (
                  <Panel title={t("addItems")}>
                    <ActionForm
                      action={updateAgendaAction.bind(null, m.id)}
                      submitLabel={t("addSubmit")}
                      fields={[{ name: "add", label: t("agenda"), type: "multiselect", options: candidates.map((c) => ({ value: c.id, label: `${c.ref} · ${c.title}` })) }]}
                    />
                  </Panel>
                ) : null}
                {open.length ? (
                  <Panel title={t("removeItems")}>
                    <ActionForm
                      action={updateAgendaAction.bind(null, m.id)}
                      submitLabel={t("removeSubmit")}
                      fields={[{ name: "remove", label: t("agenda"), type: "checkboxes", options: open.map((a) => ({ value: a.changeId, label: a.ref })) }]}
                    />
                  </Panel>
                ) : null}
                <ActionButton action={cancelMeetingAction.bind(null, m.id)} variant="destructive" confirmText={t("cancelConfirm")}>
                  {t("cancel")}
                </ActionButton>
              </div>
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
