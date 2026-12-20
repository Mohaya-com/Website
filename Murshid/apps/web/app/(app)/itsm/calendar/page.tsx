import { hasPermission } from "@murshid/core";
import { changeCalendar, monthRef } from "@murshid/core/itsm";
import { CI_CLASSES, localDate } from "@murshid/shared";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { deleteFreezeAction, saveFreezeAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { CHANGE_STATUS_VARIANT, RISK_VARIANT } from "@/components/itsm/labels";
import { monthParam } from "@/components/itsm/month";
import { MonthNav } from "@/components/itsm/month-nav";
import { enumOptions } from "@/components/itsm/options";
import { Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.calendar"))("title") };
}

type Entry =
  | { kind: "change"; id: string; ref: string; title: string; type: string; status: string; riskLevel: string; start: string; end: string }
  | { kind: "meeting"; id: string; ref: string; emergency: boolean; start: string; end: string };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { ctx } = await requirePage("itsm.change:read", { tenantWide: true });
  const tz = ctx.settings.timeZone;
  const month = monthParam((await searchParams).month, new Date(), tz);
  const { period } = monthRef(month, tz);
  const t = await getTranslations("itsm.calendar");
  const tch = await getTranslations("itsm.change");
  const tci = await getTranslations("itsm.cmdb");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const text = await textPicker();
  const manage = hasPermission(ctx, "itsm.cab:manage");
  const cal = await changeCalendar(ctx, period.start, period.end);
  const entries: Entry[] = [...cal.changes.map((c) => ({ kind: "change" as const, ...c })), ...cal.meetings.map((m) => ({ kind: "meeting" as const, ...m }))].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  const days = new Map<string, Entry[]>();
  for (const e of entries) {
    const day = localDate(new Date(e.start), tz);
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  const time = (iso: string) => format.dateTime(new Date(iso), { timeStyle: "short" });
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <MonthNav month={month} path="/itsm/calendar" />

      {cal.freezes.length ? (
        <Section title={t("freezes")} className="mb-6">
          <ul className="flex flex-col gap-3">
            {cal.freezes.map((f) => (
              <li key={f.id} className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{text(f.name)}</span>
                  <Badge variant={f.allowEmergency ? "outline" : "destructive"}>{f.allowEmergency ? t("emergencyAllowed") : t("noExceptions")}</Badge>
                </div>
                <p className="mt-1 text-muted-foreground">
                  {when(f.start)} – {when(f.end)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {f.ciClasses.length ? t("appliesTo", { classes: f.ciClasses.map((c) => tci(`class.${c}`)).join("، ") }) : t("appliesToAll")}
                </p>
                {f.reason ? (
                  <p className="mt-1" dir="auto">
                    {f.reason}
                  </p>
                ) : null}
                {manage ? (
                  <div className="mt-2">
                    <ActionButton action={deleteFreezeAction.bind(null, f.id)} variant="outline" size="sm" confirmText={t("deleteConfirm")}>
                      {t("delete")}
                    </ActionButton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={t("schedule")}>
        {days.size ? (
          <ol className="flex flex-col gap-4">
            {[...days.entries()].map(([day, items]) => (
              <li key={day}>
                <h3 className="mb-2 text-sm font-semibold">{format.dateTime(new Date(`${day}T12:00:00Z`), { weekday: "long", day: "numeric", month: "long" })}</h3>
                <ul className="flex flex-col gap-2">
                  {items.map((e) => (
                    <li key={`${e.kind}-${e.id}`} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-sm">
                      <span className="tabular-nums text-muted-foreground">
                        {time(e.start)} – {e.kind === "change" && localDate(new Date(e.end), tz) !== day ? when(e.end) : time(e.end)}
                      </span>
                      {e.kind === "change" ? (
                        <>
                          <Link href={`/itsm/changes/${e.id}`} className="text-accent hover:underline">
                            <span className="me-1">
                              <bdi className="tabular-nums">{e.ref}</bdi>
                            </span>
                            <bdi>{e.title}</bdi>
                          </Link>
                          <Badge variant={e.type === "emergency" ? "destructive" : "outline"}>{tch(`type.${e.type}`)}</Badge>
                          <Badge variant={RISK_VARIANT[e.riskLevel]}>{tch(`risk.${e.riskLevel}`)}</Badge>
                          <Badge variant={CHANGE_STATUS_VARIANT[e.status]}>{tch(`status.${e.status}`)}</Badge>
                        </>
                      ) : (
                        <>
                          <Link href={`/itsm/cab/${e.id}`} className="text-accent hover:underline">
                            <span className="me-1">
                              <bdi className="tabular-nums">{e.ref}</bdi>
                            </span>
                            {t("meeting")}
                          </Link>
                          {e.emergency ? <Badge variant="destructive">{t("ecab")}</Badge> : null}
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        )}
      </Section>

      {manage ? (
        <div className="mt-6">
          <Panel title={t("addFreeze")}>
            <ActionForm
              action={saveFreezeAction}
              submitLabel={tc("save")}
              successMessage={tc("saved")}
              resetOnSuccess
              columns={2}
              fields={[
                { name: "nameAr", label: t("nameAr"), type: "text", required: true, maxLength: 200, dir: "auto" },
                { name: "nameEn", label: t("nameEn"), type: "text", maxLength: 200, dir: "ltr" },
                { name: "startsAt", label: t("startsAt"), type: "datetime-local", required: true, hint: tch("form.timeZoneHint", { zone: tz }) },
                { name: "endsAt", label: t("endsAt"), type: "datetime-local", required: true },
                { name: "ciClasses", label: t("classes"), type: "checkboxes", options: enumOptions(CI_CLASSES, (k) => tci(`class.${k}`)), hint: t("classesHint"), wide: true },
                { name: "reason", label: tc("reason"), type: "textarea", rows: 2 },
                { name: "allowEmergency", label: t("allowEmergency"), type: "checkbox", defaultValue: "true" },
              ]}
            />
          </Panel>
        </div>
      ) : null}
    </>
  );
}
