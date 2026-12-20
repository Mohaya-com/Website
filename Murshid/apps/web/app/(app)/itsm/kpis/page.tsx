import { hasPermission } from "@murshid/core";
import { kpiDashboard, listBridgeRules, listPackages } from "@murshid/core/itsm";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { generatePackagesAction, recalculateKpisAction, recordKpiAction, retagAllAction, saveBridgeRuleAction } from "@/app/(app)/itsm/actions";
import { ActionButton } from "@/components/action-button";
import { ActionForm } from "@/components/itsm/action-form";
import { KpiCard } from "@/components/itsm/kpi-card";
import { currentMonth, monthParam } from "@/components/itsm/month";
import { MonthNav } from "@/components/itsm/month-nav";
import { PackagesTable } from "@/components/itsm/packages-table";
import { Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.kpi"))("title") };
}

export default async function KpisPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { ctx } = await requirePage("kpi:read", { tenantWide: true });
  const tz = ctx.settings.timeZone;
  const now = currentMonth(new Date(), tz);
  const month = monthParam((await searchParams).month, new Date(), tz);
  const t = await getTranslations("itsm.kpi");
  const tb = await getTranslations("itsm.bridge");
  const tc = await getTranslations("itsm.common");
  const tsp = await getTranslations("itsm.slaPage");
  const text = await textPicker();
  const manage = hasPermission(ctx, "kpi:manage");
  const [kpis, packages, rules] = await Promise.all([kpiDashboard(ctx, month, 6), listPackages(ctx, { month }), listBridgeRules(ctx)]);
  const counts = kpis.reduce<Record<string, number>>((acc, k) => ({ ...acc, [k.current.status]: (acc[k.current.status] ?? 0) + 1 }), {});

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <MonthNav month={month} path="/itsm/kpis" max={now} />

      <Section
        title={t("dashboard")}
        className="mb-6"
        actions={
          manage ? (
            <ActionButton action={recalculateKpisAction.bind(null, month)} variant="outline" size="sm">
              {t("recalculate")}
            </ActionButton>
          ) : null
        }
      >
        <p className="mb-4 flex flex-wrap gap-2 text-sm">
          {(["met", "warning", "missed", "no_data"] as const).map((s) => (
            <span key={s}>
              {t(`status.${s}`)}: <span className="font-semibold tabular-nums">{counts[s] ?? 0}</span>
            </span>
          ))}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {kpis.map((k) => (
            <KpiCard key={k.id} kpi={k}>
              {manage ? (
                <Panel title={t("record")}>
                  <ActionForm
                    action={recordKpiAction.bind(null, k.id, month)}
                    submitLabel={tc("save")}
                    successMessage={tc("saved")}
                    fields={[
                      { name: "value", label: t("value"), type: "number", required: true, step: 0.1, dir: "ltr", defaultValue: k.current.value === null ? "" : String(k.current.value) },
                      { name: "note", label: t("note"), type: "textarea", required: true, rows: 2, hint: t("noteHint") },
                    ]}
                  />
                </Panel>
              ) : null}
            </KpiCard>
          ))}
        </div>
      </Section>

      <Section title={t("packages")} className="mb-6">
        <p className="mb-3 text-sm text-muted-foreground">{t("packagesHint")}</p>
        {manage ? (
          <div className="mb-4">
            <Panel title={t("generate")}>
              <ActionForm
                action={generatePackagesAction.bind(null, month)}
                submitLabel={t("generateSubmit")}
                successMessage={t("generated")}
                fields={[{ name: "force", label: t("force"), type: "checkbox", hint: t("forceHint") }]}
              />
            </Panel>
          </div>
        ) : null}
        <PackagesTable packages={packages} />
      </Section>

      <Section
        title={tb("title")}
        actions={
          manage ? (
            <ActionButton action={retagAllAction} variant="outline" size="sm" confirmText={tb("retagConfirm")}>
              {tb("retag")}
            </ActionButton>
          ) : null
        }
      >
        <p className="mb-3 text-sm text-muted-foreground">{tb("hint")}</p>
        <ul className="flex flex-col gap-3">
          {rules.map((r) => (
            <li key={r.id} className="rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{text(r.name)}</span>
                <span className="text-xs text-muted-foreground">{r.code}</span>
                <Badge variant="outline">{tsp(`recordType.${r.recordType}`)}</Badge>
                {!r.isActive ? <Badge variant="muted">{tb("inactive")}</Badge> : null}
                {r.packages ? <Badge variant="accent">{tb("inPackages")}</Badge> : null}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {tb("controls")} <bdi dir="ltr">{r.controlRefs.join(", ")}</bdi>
                {r.kpiCodes.length ? (
                  <>
                    {" · "}
                    {tb("kpis")} <bdi dir="ltr">{r.kpiCodes.join(", ")}</bdi>
                  </>
                ) : null}
                {" · "}
                {tb("tagged", { count: r.tagged })}
              </p>
              {r.unresolvedRefs.length ? (
                <p className="mt-1 text-xs text-destructive">
                  {tb("unresolved")} <bdi dir="ltr">{r.unresolvedRefs.join(", ")}</bdi>
                </p>
              ) : null}
              {manage ? (
                <div className="mt-2">
                  <Panel title={tc("edit")}>
                    <ActionForm
                      action={saveBridgeRuleAction.bind(null, r.id, r.recordType)}
                      submitLabel={tb("save")}
                      successMessage={tc("saved")}
                      columns={2}
                      fields={[
                        { name: "nameAr", label: tb("nameAr"), type: "text", required: true, maxLength: 200, defaultValue: r.name.ar },
                        { name: "nameEn", label: tb("nameEn"), type: "text", required: true, maxLength: 200, dir: "ltr", defaultValue: r.name.en },
                        { name: "controlRefs", label: tb("controls"), type: "text", required: true, dir: "ltr", hint: tb("controlsHint"), defaultValue: r.controlRefs.join(", ") },
                        { name: "kpiCodes", label: tb("kpis"), type: "text", dir: "ltr", defaultValue: r.kpiCodes.join(", ") },
                        { name: "filter", label: tb("filter"), type: "textarea", rows: 4, dir: "ltr", hint: tb("filterHint"), defaultValue: JSON.stringify(r.filter, null, 2), wide: true },
                        { name: "packages", label: tb("inPackages"), type: "checkbox", defaultValue: String(r.packages) },
                        { name: "isActive", label: tb("active"), type: "checkbox", defaultValue: String(r.isActive) },
                      ]}
                    />
                  </Panel>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
