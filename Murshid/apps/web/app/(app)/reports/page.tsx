import { config, hasPermission } from "@murshid/core";
import { boardDashboard, type FrameworkMaturity, type GroupMaturity } from "@murshid/core/reporting";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { kpiFormatter } from "@/components/itsm/kpi-card";
import { KPI_STATUS_VARIANT } from "@/components/itsm/labels";
import { Section } from "@/components/itsm/parts";
import { LevelBadge } from "@/components/level-badge";
import { PlanChart, Sparkline } from "@/components/reports/charts";
import { ExportLinks } from "@/components/reports/export-links";
import { PLAN_STATUS_VARIANT } from "@/components/reports/labels";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("reports"))("title") };
}

export default async function ReportsPage() {
  const { ctx } = await requirePage("report:read", { tenantWide: true });
  const t = await getTranslations("reports");
  const tk = await getTranslations("itsm.kpi");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const rtl = locale === "ar";
  const d = await boardDashboard(ctx);
  const canExport = hasPermission(ctx, "report:export");
  const pdf = !!config().PDF_CHROMIUM_PATH;
  const lvl = (v: number | null) => (v === null ? "—" : format.number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const pct = (v: number | null) => (v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 }));
  const day = (iso: string) => format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const fmtKpi = await kpiFormatter();
  const onTime = d.tasks.dueToDate ? d.tasks.doneOfDue / d.tasks.dueToDate : null;

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle", { date: day(d.asOf) })} />

      {canExport ? (
        <Section title={t("exports.title")} className="mb-6">
          <p className="mb-3 text-sm text-muted-foreground">{t("exports.body")}</p>
          <div className="flex flex-col gap-4">
            <ExportLinks label={t("exports.board")} base="/api/v1/reports/board" pdf={pdf} />
            {d.frameworks.map((f) => (
              <ExportLinks key={f.id} label={t("exports.sama", { code: f.code })} base={`/api/v1/reports/sama?frameworkId=${f.id}`} pdf={pdf} />
            ))}
          </div>
          {!pdf ? <p className="mt-3 text-xs text-muted-foreground">{t("exports.noPdf")}</p> : null}
        </Section>
      ) : null}

      <div className="mb-6 flex flex-col gap-6">
        {d.frameworks.map((f) => frameworkCard(f))}
        {d.frameworks.length === 0 ? <p className="text-sm text-muted-foreground">{t("noFrameworks")}</p> : null}
      </div>

      <Section title={t("delivery.title")} className="mb-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("delivery.open")} value={format.number(d.tasks.open)} />
          <Stat label={t("delivery.overdue")} value={format.number(d.tasks.overdue)} />
          <Stat label={t("delivery.dueToDate")} value={format.number(d.tasks.dueToDate)} hint={t("delivery.doneOfDue", { done: d.tasks.doneOfDue })} />
          <Stat label={t("delivery.onTime")} value={pct(onTime)} />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(["open", "overdue", "done"] as const).map((k) => (
            <div key={k} className="flex flex-col gap-1 rounded-md border border-border p-3">
              <span className="text-xs text-muted-foreground">{t(`delivery.trend.${k}`)}</span>
              {d.tasks.trend[k].length > 1 ? (
                <Sparkline
                  points={d.tasks.trend[k]}
                  rtl={rtl}
                  color={k === "overdue" ? "#a32a16" : "#0b2457"}
                  label={t("delivery.trendLabel", {
                    days: d.tasks.trend[k].length,
                    first: d.tasks.trend[k][0]!.value,
                    last: d.tasks.trend[k].at(-1)!.value,
                  })}
                />
              ) : (
                <span className="text-xs text-muted-foreground">{t("delivery.noTrend")}</span>
              )}
            </div>
          ))}
        </div>
      </Section>

      <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Section title={t("departments.title")}>
          {groupTable(d.departments, t("departments.title"), t("departments.name"))}
        </Section>
        <Section title={t("people.title")}>
          {groupTable(d.people, t("people.title"), t("people.name"))}
        </Section>
      </div>

      <Section title={t("itsm.title")} className="mb-6">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label={t("itsm.incidentsOpen")} value={format.number(d.itsm.incidentsOpen)} />
          <Stat label={t("itsm.slaBreachedOpen")} value={format.number(d.itsm.slaBreachedOpen)} />
          <Stat label={t("itsm.evidenceAwaiting")} value={format.number(d.itsm.evidenceAwaiting)} />
          <Stat
            label={t("itsm.slaCompliance", { month: d.month })}
            value={d.itsm.sla?.compliance == null ? "—" : format.number(d.itsm.sla.compliance / 100, { style: "percent", maximumFractionDigits: 1 })}
            hint={d.itsm.sla ? t("itsm.slaCounts", { met: d.itsm.sla.met, stopped: d.itsm.sla.stopped }) : undefined}
          />
        </div>
        {d.itsm.kpis?.length ? (
          <div className="mt-4">
            <Table scrollLabel={t("itsm.kpis")}>
              <THead>
                <tr>
                  <TH>{t("itsm.kpi")}</TH>
                  <TH>{t("itsm.value")}</TH>
                  <TH>{t("itsm.target")}</TH>
                  <TH>{t("itsm.status")}</TH>
                </tr>
              </THead>
              <TBody>
                {d.itsm.kpis.map((k) => (
                  <TR key={k.code}>
                    <TD>
                      <bdi className="font-mono text-xs">{k.code}</bdi> <span>{text(k.name)}</span>
                    </TD>
                    <TD className="tabular-nums">{fmtKpi(k.value, k.unit)}</TD>
                    <TD className="tabular-nums">{fmtKpi(k.target, k.unit)}</TD>
                    <TD>
                      <Badge variant={KPI_STATUS_VARIANT[k.status]}>{tk(`status.${k.status}`)}</Badge>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : null}
      </Section>

      <nav aria-label={t("more.label")} className="flex flex-wrap gap-4 text-sm">
        <Link href="/simulator" className="text-accent hover:underline">
          {t("more.simulator")}
        </Link>
        <Link href="/inspections" className="text-accent hover:underline">
          {t("more.inspections")}
        </Link>
        <Link href="/regulatory" className="text-accent hover:underline">
          {t("more.regulatory")}
        </Link>
        <Link href="/simulator/cross-impact" className="text-accent hover:underline">
          {t("more.crossImpact")}
        </Link>
      </nav>
    </>
  );

  function frameworkCard(f: FrameworkMaturity) {
    const p = f.plan;
    const actualToday = p?.actual.at(-1)?.level ?? f.overall.level;
    return (
      <Card key={f.id} aria-labelledby={`fw-${f.id}`}>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle id={`fw-${f.id}`}>
              <bdi>{f.code}</bdi> · {text(f.name)}
            </CardTitle>
            {p ? <Badge variant={PLAN_STATUS_VARIANT[p.status]}>{t(`plan.status.${p.status}`)}</Badge> : null}
          </div>
          <CardDescription>
            {t("framework.assessed", { assessed: f.overall.assessed, total: f.overall.total })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label={t("framework.level")} value={<LevelBadge level={f.overall.level} label={lvl(f.overall.level)} className="text-base" />} />
            <Stat label={t("framework.target")} value={lvl(f.overall.target)} />
            <Stat label={t("framework.atTarget")} value={pct(f.overall.atTarget)} />
            <Stat label={t("plan.plannedToday")} value={p ? lvl(p.plannedToday) : "—"} hint={p ? t("plan.deadline", { date: day(p.deadline) }) : t("plan.none")} />
          </div>
          {p ? (
            <figure className="flex flex-col gap-2">
              <PlanChart
                planned={p.planned}
                actual={p.actual}
                start={p.start}
                deadline={p.deadline}
                today={d.asOf}
                rtl={rtl}
                startLabel={day(p.start)}
                deadlineLabel={day(p.deadline)}
                label={t("plan.chartLabel", { planned: lvl(p.plannedToday), actual: lvl(actualToday), status: t(`plan.status.${p.status}`) })}
              />
              <figcaption className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                <span>
                  <span aria-hidden className="me-1 inline-block w-6 border-t-2 border-dashed border-muted-foreground align-middle" />
                  {t("plan.planned")}
                </span>
                <span>
                  <span aria-hidden className="me-1 inline-block w-6 border-t-2 border-gold-700 align-middle" />
                  {t("plan.actual")}
                </span>
              </figcaption>
            </figure>
          ) : null}
          <Table scrollLabel={t("framework.domains", { code: f.code })}>
            <THead>
              <tr>
                <TH>{t("framework.domain")}</TH>
                <TH>{t("framework.level")}</TH>
                <TH>{t("framework.target")}</TH>
                <TH>{t("framework.atTarget")}</TH>
              </tr>
            </THead>
            <TBody>
              {f.domains.map((dm) => (
                <TR key={dm.id}>
                  <TD>
                    <bdi className="font-mono text-xs">{dm.code}</bdi> <span>{text(dm.title)}</span>
                  </TD>
                  <TD>
                    <LevelBadge level={dm.aggregate.level} label={lvl(dm.aggregate.level)} />
                  </TD>
                  <TD className="tabular-nums">{lvl(dm.aggregate.target)}</TD>
                  <TD className="tabular-nums">{pct(dm.aggregate.atTarget)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
    );
  }

  function groupTable(rows: GroupMaturity[], label: string, nameHeader: string) {
    if (!rows.length) return <p className="text-sm text-muted-foreground">{t("noRows")}</p>;
    return (
      <Table scrollLabel={label}>
        <THead>
          <tr>
            <TH>{nameHeader}</TH>
            <TH>{t("framework.level")}</TH>
            <TH>{t("framework.atTarget")}</TH>
            <TH>{t("delivery.open")}</TH>
            <TH>{t("delivery.overdue")}</TH>
          </tr>
        </THead>
        <TBody>
          {rows.map((r) => (
            <TR key={r.id}>
              <TD>
                <bdi>{typeof r.name === "string" ? r.name : text(r.name)}</bdi>
              </TD>
              <TD>
                <LevelBadge level={r.aggregate.level} label={lvl(r.aggregate.level)} />
              </TD>
              <TD className="tabular-nums">{pct(r.aggregate.atTarget)}</TD>
              <TD className="tabular-nums">{format.number(r.openTasks)}</TD>
              <TD className="tabular-nums">{r.overdueTasks ? <Badge variant="warning">{format.number(r.overdueTasks)}</Badge> : "0"}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    );
  }
}
