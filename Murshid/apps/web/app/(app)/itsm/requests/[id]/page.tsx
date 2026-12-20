import { NotFoundError } from "@murshid/core";
import { getRequest, itsmOptions } from "@murshid/core/itsm";
import { pickText, requestTransition, type RequestStatus } from "@murshid/shared";
import { Badge, buttonVariants, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { cache, type ReactNode } from "react";
import { assignRequestAction, commentRequestAction, moveRequestAction } from "@/app/(app)/itsm/actions";
import { ApprovalSteps } from "@/components/approvals/steps";
import { ActionForm } from "@/components/itsm/action-form";
import { isId, REQUEST_STATUS_VARIANT } from "@/components/itsm/labels";
import { formOptions } from "@/components/itsm/options";
import { ActivityFeed, BackLink, ControlTags, Facts, Panel, Section, SlaClocks } from "@/components/itsm/parts";
import { pageContext } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  // Requesters see their own requests; getRequest decides who may read this one.
  const page = await pageContext();
  if (!isId(id)) notFound();
  try {
    return { ...page, request: await getRequest(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { request } = await load((await params).id);
  return { title: `${request.ref} · ${(await textPicker())(request.item.name)}` };
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, request: r } = await load((await params).id);
  const t = await getTranslations("itsm.request");
  const tc = await getTranslations("itsm.common");
  const ta = await getTranslations("approvals");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const manage = r.can.manage;
  const open = ["submitted", "pending_approval", "approved", "in_fulfilment"].includes(r.status);
  const o = manage ? formOptions(await itsmOptions(ctx), locale) : null;
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const moves = manage ? r.next : r.can.cancel ? (["cancelled"] as RequestStatus[]) : [];
  const needsReason = moves.filter((to) => requestTransition(r.status, to)?.reason);
  const answer = (key: string): ReactNode => {
    const field = r.item.form.find((f) => f.key === key);
    const v = r.answers[key];
    if (v === undefined || v === "") return "—";
    if (typeof v === "boolean") return v ? tc("yes") : tc("no");
    if (field?.type === "select") {
      const option = field.options?.find((o) => o.value === v);
      return option ? pickText(option.label, locale) : String(v);
    }
    return (
      <span className="whitespace-pre-line" dir="auto">
        {String(v)}
      </span>
    );
  };

  return (
    <>
      <BackLink href={manage ? "/itsm/requests" : "/itsm/portal"} label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums text-muted-foreground">{r.ref}</bdi>
            </span>
            {text(r.item.name)}
          </span>
        }
        description={<Badge variant={REQUEST_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>}
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("answers")}>
            {r.item.form.length ? <Facts items={r.item.form.map((f) => [pickText(f.label, locale), answer(f.key)] as [string, ReactNode])} /> : <p className="text-sm text-muted-foreground">{t("noAnswers")}</p>}
          </Section>

          {r.approval ? (
            <Section title={ta("title")}>
              <div className="flex flex-col gap-3">
                <ApprovalSteps request={r.approval} />
                {r.approval.canDecide ? (
                  <Link href="/approvals" className={buttonVariants({ variant: "accent" }) + " self-start"}>
                    {t("goDecide")}
                  </Link>
                ) : null}
              </div>
            </Section>
          ) : null}

          {r.fulfilmentNotes ? (
            <Section title={t("fulfilmentNotes")}>
              <p className="whitespace-pre-line text-sm" dir="auto">
                {r.fulfilmentNotes}
              </p>
            </Section>
          ) : null}

          <Section title={tc("sla")}>
            <SlaClocks clocks={r.sla} />
          </Section>

          <Section title={tc("history")}>
            <div className="flex flex-col gap-4">
              <ActivityFeed items={r.activity} />
              {r.status !== "closed" && r.status !== "cancelled" ? (
                <Panel title={tc("addComment")}>
                  <ActionForm
                    action={commentRequestAction.bind(null, r.id)}
                    submitLabel={tc("send")}
                    resetOnSuccess
                    fields={[
                      { name: "body", label: tc("commentBody"), type: "textarea", required: true, rows: 3, maxLength: 8000 },
                      ...(manage ? [{ name: "internal", label: tc("internal"), type: "checkbox" as const, hint: tc("internalHint") }] : []),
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
                [tc("requester"), r.requesterName ? <bdi>{r.requesterName}</bdi> : "—"],
                [t("for"), r.forName ? <bdi>{r.forName}</bdi> : "—"],
                [tc("group"), r.groupName ? text(r.groupName) : "—"],
                [tc("assignee"), r.assigneeName ? <bdi>{r.assigneeName}</bdi> : tc("unassigned")],
                [tc("opened"), when(r.createdAt)],
                [t("fulfilledAt"), when(r.fulfilledAt)],
                [t("closedAt"), when(r.closedAt)],
                [t("item"), <Link key="i" href={`/itsm/catalog/${r.item.id}`} className="text-accent hover:underline">{text(r.item.name)}</Link>],
              ]}
            />
          </Section>

          {moves.length ? (
            <Section title={manage ? tc("move") : t("cancel")}>
              <ActionForm
                action={moveRequestAction.bind(null, r.id)}
                submitLabel={manage ? tc("moveSubmit") : t("cancel")}
                variant={manage ? "default" : "destructive"}
                fields={[
                  manage
                    ? { name: "to", label: tc("moveTo"), type: "select", options: moves.map((s) => ({ value: s, label: t(`status.${s}`) })) }
                    : { name: "to", label: "", type: "hidden", defaultValue: "cancelled" },
                  { name: "reason", label: tc("reason"), type: "textarea", rows: 2, hint: tc("reasonHint"), ...(manage ? { showWhen: { field: "to", values: needsReason } } : { required: true, minLength: 10 }) },
                  ...(manage ? [{ name: "notes", label: t("fulfilmentNotes"), type: "textarea" as const, rows: 3, hint: t("notesHint"), showWhen: { field: "to", values: ["fulfilled"] } }] : []),
                ]}
              />
              {manage ? <p className="mt-2 text-xs text-muted-foreground">{t("moveHint")}</p> : null}
            </Section>
          ) : null}

          {o && open ? (
            <Section title={tc("assign")}>
              <ActionForm
                action={assignRequestAction.bind(null, r.id)}
                submitLabel={tc("assignSubmit")}
                fields={[
                  { name: "groupId", label: tc("group"), type: "select", emptyOption: tc("noneOption"), options: o.groups, defaultValue: r.groupId ?? "" },
                  { name: "assigneeId", label: tc("assignee"), type: "select", emptyOption: tc("unassigned"), options: o.people, defaultValue: r.assigneeId ?? "", filterBy: { field: "groupId", map: o.members } },
                ]}
              />
            </Section>
          ) : null}

          {manage ? (
            <Section title={tc("controls")}>
              <p className="mb-2 text-xs text-muted-foreground">{tc("controlsHint")}</p>
              <ControlTags tags={r.tags} />
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
