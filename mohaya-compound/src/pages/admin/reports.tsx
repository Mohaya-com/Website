import { useTranslation } from "react-i18next";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { useSession } from "@/features/auth/session";
import { fetchReport } from "@/features/reports/api";
import { BarList, ChartCard, DailyChart, DateRangeBar, ExportButton, HourlyChart, Kpi, useRange } from "@/features/reports/ui";

const MAINT_ORDER = ["submitted", "accepted", "assigned", "scheduled", "in_progress", "on_hold", "reopened", "completed", "resident_confirmed", "closed", "cancelled"];

export default function AdminReportsPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const { preset, range, setPreset, setRange } = useRange("7d");
  const q = useAsync(() => fetchReport(compoundId, range), [compoundId, range.from, range.to]);
  const nf = (v: number | null | undefined, key?: "minutes" | "hours") =>
    v === null || v === undefined ? t("reports.kpi.noData") : key ? t(`reports.kpi.${key}`, { value: v }) : String(v);
  const fmtDay = (d: string) => new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn-ca-gregory" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  return (
    <AppShell role="ADMIN" title={t("reports.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <DateRangeBar preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} />

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (() => {
            const k = q.data.kpis;
            return (
              <>
                <section aria-labelledby="sec-access" className="grid gap-3">
                  <h2 id="sec-access" className="text-lg font-extrabold">{t("reports.sections.access")}</h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Kpi label={t("reports.kpi.visitors")} value={k.visitors} />
                    <Kpi label={t("reports.kpi.deliveries")} value={k.deliveries} sub={t("reports.kpi.avgDelivery") + ": " + nf(k.avg_delivery_minutes, "minutes")} />
                    <Kpi label={t("reports.kpi.technicians")} value={k.technicians} />
                    <Kpi label={t("reports.kpi.overdue")} value={k.overdue} tone={k.overdue ? "warning" : "default"} sub={t("reports.kpi.notConfirmed") + ": " + k.deliveries_not_confirmed} />
                  </div>
                  <div className="grid gap-3 xl:grid-cols-3">
                    <ChartCard title={t("reports.charts.daily")} className="xl:col-span-2"><DailyChart data={q.data.daily} formatDay={fmtDay} /></ChartCard>
                    <ChartCard title={t("reports.charts.hourly")}><HourlyChart data={q.data.hourly} /></ChartCard>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <ChartCard title={t("reports.charts.topVillas")}>
                      <BarList items={q.data.top_villas.map((v) => ({ label: t("reports.alerts.villa", { villa: v.villa }), value: v.count }))} />
                    </ChartCard>
                    <ChartCard title={t("reports.sections.security")}>
                      <div className="mb-3 grid grid-cols-2 gap-3">
                        <Kpi label={t("reports.kpi.alerts")} value={k.alerts} tone={k.alerts_open ? "error" : "default"} sub={t("reports.kpi.alertsOpen", { count: k.alerts_open })} />
                        <Kpi label={t("reports.kpi.avgVisit")} value={nf(k.avg_visit_minutes, "minutes")} />
                      </div>
                      <BarList items={Object.entries(q.data.alerts_by_kind).map(([kind, n]) => ({ label: t(`reports.alerts.kinds.${kind}`), value: n }))} />
                    </ChartCard>
                  </div>
                </section>

                <section aria-labelledby="sec-maint" className="grid gap-3">
                  <h2 id="sec-maint" className="text-lg font-extrabold">{t("reports.sections.maintenance")}</h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Kpi label={t("reports.kpi.mCreated")} value={k.maintenance_created} sub={t("reports.kpi.mUrgent") + ": " + k.maintenance_urgent} />
                    <Kpi label={t("reports.kpi.mCompleted")} value={k.maintenance_completed} />
                    <Kpi label={t("reports.kpi.resolution")} value={nf(k.avg_resolution_hours, "hours")} />
                    <Kpi label={t("reports.kpi.satisfaction")} tone={k.satisfaction !== null ? "good" : "default"}
                      value={k.satisfaction !== null ? <>{k.satisfaction}<span className="text-base text-muted"> / 5</span></> : t("reports.kpi.noData")}
                      sub={t("reports.kpi.ratings", { count: k.ratings })} />
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <ChartCard title={t("reports.charts.byCategory")}>
                      <BarList items={q.data.maintenance_by_category.map((c) => ({ label: t(`maintenance.categories.${c.category}`, { defaultValue: c.category }), value: c.count }))} />
                    </ChartCard>
                    <ChartCard title={t("reports.charts.byStatus")}>
                      <BarList items={MAINT_ORDER.filter((s) => q.data!.maintenance_by_status[s]).map((s) => ({ label: t(`maintenance.status.${s}`), value: q.data!.maintenance_by_status[s]! }))} />
                    </ChartCard>
                  </div>
                </section>

                <section aria-labelledby="sec-export" className="grid gap-3 rounded-lg border border-line bg-ivory p-4">
                  <h2 id="sec-export" className="text-lg font-extrabold">{t("reports.export.title")}</h2>
                  <p className="text-sm text-muted">{t("reports.export.note")}</p>
                  <div className="flex flex-wrap items-start gap-3">
                    {(["visits", "maintenance", "alerts", "audit"] as const).map((ds) => (
                      <ExportButton key={ds} compoundId={compoundId} dataset={ds} range={range} label={t(`reports.export.${ds}`)} />
                    ))}
                  </div>
                </section>
              </>
            );
          })() : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
