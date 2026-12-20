import { hasPermission } from "@murshid/core";
import { slaReport, slaSettings } from "@murshid/core/itsm";
import { Badge, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { savePolicyAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { currentMonth, monthParam } from "@/components/itsm/month";
import { MonthNav } from "@/components/itsm/month-nav";
import { Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.slaPage"))("title") };
}

const RECORD_PATH: Record<string, string> = { incident: "incidents", request: "requests", problem: "problems", change: "changes" };

export default async function SlaPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { ctx } = await requirePage("kpi:read", { tenantWide: true });
  const tz = ctx.settings.timeZone;
  const month = monthParam((await searchParams).month, new Date(), tz);
  const t = await getTranslations("itsm.slaPage");
  const ts = await getTranslations("itsm.sla");
  const tc = await getTranslations("itsm.common");
  const tp = await getTranslations("itsm.priority");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const admin = hasPermission(ctx, "itsm.sla:manage");
  const [report, settings] = await Promise.all([slaReport(ctx, month, 200), hasPermission(ctx, "itsm.incident:read") ? slaSettings(ctx) : null]);
  const pct = (v: number | null) => (v === null ? "—" : format.number(v / 100, { style: "percent", maximumFractionDigits: 1 }));
  const duration = (m: number | null) => {
    if (m === null) return "—";
    const h = Math.floor(m / 60);
    return h ? ts("hoursMinutes", { hours: h, minutes: Math.round(m % 60) }) : ts("minutes", { minutes: Math.round(m) });
  };
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const day = (d: number) => format.dateTime(new Date(Date.UTC(2024, 0, 7 + d, 12)), { weekday: "short" });

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <MonthNav month={month} path="/itsm/sla" max={currentMonth(new Date(), tz)} />

      <Section
        title={t("report")}
        className="mb-6"
        actions={
          <a href={`/api/v1/itsm/sla-report?month=${month}&locale=${locale}`} className="text-sm text-accent hover:underline" download>
            {t("download")}
          </a>
        }
      >
        <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ["compliance", pct(report.totals.compliance)],
              ["met", String(report.totals.met)],
              ["breached", String(report.totals.breached)],
              ["openBreached", String(report.totals.openBreached)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-md border border-border p-3">
              <dt className="text-xs text-muted-foreground">{t(`totals.${k}`)}</dt>
              <dd className="text-xl font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        {report.rows.length ? (
          <Table scrollLabel={t("report")}>
            <THead>
              <tr>
                <TH>{t("policy")}</TH>
                <TH>{t("kind")}</TH>
                <TH>{t("target")}</TH>
                <TH>{t("stopped")}</TH>
                <TH>{t("metCol")}</TH>
                <TH>{t("breachedCol")}</TH>
                <TH>{t("compliance")}</TH>
                <TH>{t("average")}</TH>
                <TH>{t("openBreached")}</TH>
              </tr>
            </THead>
            <TBody>
              {report.rows.map((r) => (
                <TR key={`${r.policyId}-${r.kind}`}>
                  <TD>
                    {text(r.policyName)} <span className="text-xs text-muted-foreground">({r.policyCode})</span>
                  </TD>
                  <TD className="text-sm">{ts(`kind.${r.kind}`)}</TD>
                  <TD className="whitespace-nowrap text-sm">{duration(r.targetMinutes)}</TD>
                  <TD className="tabular-nums">{r.stopped}</TD>
                  <TD className="tabular-nums">{r.met}</TD>
                  <TD className="tabular-nums">{r.breached}</TD>
                  <TD className="tabular-nums">{pct(r.compliance)}</TD>
                  <TD className="whitespace-nowrap text-sm">{duration(r.avgMinutes)}</TD>
                  <TD className="tabular-nums">{r.openBreached}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noData")}</p>
        )}
        <p className="mt-2 text-xs text-muted-foreground">{t("reportHint")}</p>
      </Section>

      {report.breaches.length ? (
        <Section title={t("breaches", { count: report.breaches.length })} className="mb-6">
          <Table scrollLabel={t("breaches", { count: report.breaches.length })}>
            <THead>
              <tr>
                <TH>{tc("ref")}</TH>
                <TH>{tc("title")}</TH>
                <TH>{t("priority")}</TH>
                <TH>{t("kind")}</TH>
                <TH>{t("policy")}</TH>
                <TH>{t("breachedAt")}</TH>
              </tr>
            </THead>
            <TBody>
              {report.breaches.slice(0, 100).map((b, i) => (
                <TR key={`${b.recordId}-${b.kind}-${i}`}>
                  <TD className="whitespace-nowrap">
                    {RECORD_PATH[b.recordType] ? (
                      <Link href={`/itsm/${RECORD_PATH[b.recordType]}/${b.recordId}`} className="text-accent hover:underline">
                        <bdi className="tabular-nums">{b.ref}</bdi>
                      </Link>
                    ) : (
                      <bdi>{b.ref}</bdi>
                    )}
                  </TD>
                  <TD>
                    <bdi>{b.title}</bdi>
                  </TD>
                  <TD className="text-sm">{b.priority ? tp(String(b.priority)) : "—"}</TD>
                  <TD className="text-sm">{ts(`kind.${b.kind}`)}</TD>
                  <TD className="text-sm">{b.policyCode}</TD>
                  <TD className="whitespace-nowrap text-sm">{when(b.breachedAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {report.breaches.length > 100 ? <p className="mt-2 text-xs text-muted-foreground">{t("moreInWorkbook")}</p> : null}
        </Section>
      ) : null}

      {settings ? (
        <Section title={t("policies")} className="mb-6">
          <ul className="flex flex-col gap-3">
            {settings.policies.map((p) => (
              <li key={p.id} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{text(p.name)}</span>
                  <span className="text-xs text-muted-foreground">{p.code}</span>
                  <Badge variant="outline">{t(`recordType.${p.recordType}`)}</Badge>
                  {!p.isActive ? <Badge variant="muted">{t("inactive")}</Badge> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("targets", { response: p.responseMinutes ? duration(p.responseMinutes) : "—", resolution: duration(p.resolutionMinutes) })}
                  {p.priorities.length ? ` · ${p.priorities.map((n) => tp(String(n))).join("، ")}` : null}
                  {" · "}
                  {p.calendarName ? text(p.calendarName) : ts("roundTheClock")}
                </p>
                {admin ? (
                  <div className="mt-2">
                    <Panel title={tc("edit")}>
                      <ActionForm
                        action={savePolicyAction.bind(null, p.id)}
                        submitLabel={tc("save")}
                        successMessage={tc("saved")}
                        columns={2}
                        fields={[
                          { name: "code", label: t("code"), type: "hidden", defaultValue: p.code },
                          { name: "recordType", label: "", type: "hidden", defaultValue: p.recordType },
                          { name: "serviceIds", label: "", type: "hidden", defaultValue: p.serviceIds.join(",") },
                          { name: "nameAr", label: t("nameAr"), type: "text", required: true, maxLength: 100, defaultValue: p.name.ar },
                          { name: "nameEn", label: t("nameEn"), type: "text", required: true, maxLength: 100, dir: "ltr", defaultValue: p.name.en },
                          { name: "responseMinutes", label: t("responseMinutes"), type: "number", min: 1, max: 100000, defaultValue: p.responseMinutes ? String(p.responseMinutes) : "" },
                          { name: "resolutionMinutes", label: t("resolutionMinutes"), type: "number", required: true, min: 1, max: 1000000, defaultValue: String(p.resolutionMinutes) },
                          ...(p.recordType === "incident"
                            ? [{ name: "priorities", label: t("priorities"), type: "checkboxes" as const, options: [1, 2, 3, 4].map((n) => ({ value: String(n), label: tp(String(n)) })), defaultValue: p.priorities.join(",") }]
                            : []),
                          {
                            name: "calendarId",
                            label: t("calendar"),
                            type: "select",
                            emptyOption: ts("roundTheClock"),
                            options: settings.calendars.map((c) => ({ value: c.id, label: text(c.name) })),
                            defaultValue: p.calendarId ?? "",
                          },
                          { name: "pauseStatuses", label: t("pauseStatuses"), type: "text", dir: "ltr", hint: t("pauseHint"), defaultValue: p.pauseStatuses.join(", ") },
                          ...(p.recordType === "request" ? [{ name: "itemCodes", label: t("itemCodes"), type: "text" as const, dir: "ltr" as const, hint: t("itemCodesHint"), defaultValue: p.itemCodes.join(", ") }] : []),
                          { name: "position", label: t("position"), type: "number", min: 0, max: 1000, defaultValue: String(p.position) },
                          { name: "isActive", label: t("active"), type: "checkbox", defaultValue: String(p.isActive) },
                        ]}
                      />
                    </Panel>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">{t("policiesHint")}</p>
        </Section>
      ) : null}

      {settings ? (
        <Section title={t("calendars")}>
          <ul className="flex flex-col gap-2 text-sm">
            {settings.calendars.map((c) => (
              <li key={c.id}>
                <span className="font-medium">{text(c.name)}</span>
                {c.isDefault ? (
                  <span className="ms-2">
                    <Badge variant="outline">{t("default")}</Badge>
                  </span>
                ) : null}
                <p className="text-muted-foreground">
                  {t("hours", { days: c.workweek.map(day).join("، "), from: hhmm(c.dayStart), to: hhmm(c.dayEnd), zone: c.timeZone })}
                </p>
                {c.holidays.length ? <p className="text-xs text-muted-foreground">{t("holidays", { count: c.holidays.length })}</p> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </>
  );
}
