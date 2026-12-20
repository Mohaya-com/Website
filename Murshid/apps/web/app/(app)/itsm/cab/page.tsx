import { hasPermission } from "@murshid/core";
import { itsmOptions, listChanges, listMeetings } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { scheduleMeetingAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { formOptions } from "@/components/itsm/options";
import { Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.cab"))("title") };
}

const MEETING_VARIANT: Record<string, "accent" | "success" | "muted"> = { planned: "accent", held: "success", cancelled: "muted" };

export default async function CabPage() {
  const { ctx } = await requirePage("itsm.change:read", { tenantWide: true });
  const t = await getTranslations("itsm.cab");
  const tc = await getTranslations("itsm.common");
  const tch = await getTranslations("itsm.change");
  const format = await getFormatter();
  const text = await textPicker();
  const manage = hasPermission(ctx, "itsm.cab:manage");
  const [upcoming, all, options, candidates] = await Promise.all([
    listMeetings(ctx, { upcoming: true }),
    listMeetings(ctx),
    manage ? itsmOptions(ctx) : null,
    manage ? listChanges(ctx, { status: "open" }) : [],
  ]);
  const past = all.filter((m) => !upcoming.some((u) => u.id === m.id)).slice(0, 30);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
  const table = (rows: typeof all, label: string) => (
    <Table scrollLabel={label}>
      <THead>
        <tr>
          <TH>{tc("ref")}</TH>
          <TH>{t("board")}</TH>
          <TH>{t("scheduledAt")}</TH>
          <TH>{t("agenda")}</TH>
          <TH>{tc("status")}</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((m) => (
          <TR key={m.id}>
            <TD className="whitespace-nowrap">
              <Link href={`/itsm/cab/${m.id}`} className="text-accent hover:underline">
                <bdi className="tabular-nums">{m.ref}</bdi>
              </Link>
            </TD>
            <TD>
              {text(m.groupName)}
              {m.emergency ? (
                <span className="ms-2">
                  <Badge variant="destructive">{t("emergency")}</Badge>
                </span>
              ) : null}
            </TD>
            <TD className="whitespace-nowrap text-sm">{when(m.scheduledAt)}</TD>
            <TD className="text-sm tabular-nums">{t("decided", { decided: m.decided, items: m.items })}</TD>
            <TD>
              <Badge variant={MEETING_VARIANT[m.status] ?? "muted"}>{t(`status.${m.status}`)}</Badge>
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {o && manage ? (
        <div className="mb-6">
          <Panel title={t("schedule")}>
            <ActionForm
              action={scheduleMeetingAction}
              submitLabel={t("scheduleSubmit")}
              variant="accent"
              columns={2}
              fields={[
                { name: "groupId", label: t("board"), type: "select", options: o.cabs, required: true },
                { name: "scheduledAt", label: t("scheduledAt"), type: "datetime-local", required: true, hint: tch("form.timeZoneHint", { zone: ctx.settings.timeZone }) },
                { name: "durationMinutes", label: t("duration"), type: "number", min: 15, max: 480, step: 15, defaultValue: "60" },
                { name: "location", label: t("location"), type: "text", maxLength: 200 },
                { name: "chairId", label: t("chair"), type: "select", emptyOption: t("chairMe"), options: o.people },
                {
                  name: "changeIds",
                  label: t("agenda"),
                  type: "multiselect",
                  options: candidates
                    .filter((c) => ["submitted", "assessment", "cab_review"].includes(c.status))
                    .map((c) => ({ value: c.id, label: `${c.ref} · ${c.title} (${tch(`status.${c.status}`)})` })),
                  hint: t("agendaHint"),
                },
              ]}
            />
          </Panel>
        </div>
      ) : null}
      <Section title={t("upcoming")}>{upcoming.length ? table(upcoming, t("upcoming")) : <EmptyState icon={<Users />} title={t("noUpcoming")} />}</Section>
      {past.length ? (
        <div className="mt-6">
          <Section title={t("past")}>{table(past, t("past"))}</Section>
        </div>
      ) : null}
    </>
  );
}
