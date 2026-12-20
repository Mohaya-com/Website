import { hasPermission } from "@murshid/core";
import { itsmOptions, listCis, listPatches, patchCoverageReport } from "@murshid/core/itsm";
import { addDays, localDate, PATCH_SEVERITIES } from "@murshid/shared";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { createPatchAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { PATCH_STATUS_VARIANT, SEVERITY_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { FilterChips, Panel, qs, Section } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.patch"))("title") };
}

const VIEWS = ["open", "overdue", "exception", "all"] as const;
type View = (typeof VIEWS)[number];

export default async function PatchesPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const { ctx } = await requirePage("itsm.change:read", { tenantWide: true });
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "open";
  const t = await getTranslations("itsm.patch");
  const tc = await getTranslations("itsm.common");
  const tci = await getTranslations("itsm.cmdb");
  const format = await getFormatter();
  const manage = hasPermission(ctx, "itsm.change:manage");
  const today = localDate(new Date(), ctx.settings.timeZone);
  const [rows, coverage, options, cis] = await Promise.all([
    listPatches(ctx, {
      q: sp.q,
      ...(view === "open" ? { status: "open" as const } : view === "overdue" ? { overdue: true } : view === "exception" ? { status: "exception" as const } : {}),
    }),
    patchCoverageReport(ctx, addDays(today, -89), today),
    manage ? itsmOptions(ctx) : null,
    manage && hasPermission(ctx, "itsm.cmdb:read") ? listCis(ctx, { pageSize: 200 }) : { items: [], total: 0 },
  ]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const day = (d: string) => format.dateTime(new Date(`${d}T12:00:00Z`), { dateStyle: "medium" });
  const pct = (v: number | null) => (v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 }));
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Section title={t("coverage.title")} className="mb-6">
        <p className="mb-3 text-xs text-muted-foreground">{t("coverage.hint")}</p>
        <Table scrollLabel={t("coverage.title")}>
          <THead>
            <tr>
              <TH>{t("severity.label")}</TH>
              <TH>{t("coverage.patches")}</TH>
              <TH>{t("coverage.completed")}</TH>
              <TH>{t("coverage.withinTarget")}</TH>
              <TH>{t("coverage.overdue")}</TH>
              <TH>{t("coverage.exceptions")}</TH>
              <TH>{t("coverage.share")}</TH>
              <TH>{t("coverage.meanDays")}</TH>
            </tr>
          </THead>
          <TBody>
            {coverage.map((r) => (
              <TR key={r.severity}>
                <TD>
                  <Badge variant={SEVERITY_VARIANT[r.severity]}>{t(`severity.${r.severity}`)}</Badge>
                </TD>
                <TD className="tabular-nums">{r.patches}</TD>
                <TD className="tabular-nums">{r.completed}</TD>
                <TD className="tabular-nums">{r.withinTarget}</TD>
                <TD className="tabular-nums">{r.overdue}</TD>
                <TD className="tabular-nums">{r.exceptions}</TD>
                <TD className="tabular-nums">{pct(r.coverage)}</TD>
                <TD className="tabular-nums">{r.meanDaysToPatch ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Section>

      {o ? (
        <div className="mb-6">
          <Panel title={t("new")}>
            <ActionForm
              action={createPatchAction}
              submitLabel={t("create")}
              variant="accent"
              columns={2}
              fields={[
                { name: "reference", label: t("reference"), type: "text", required: true, minLength: 3, maxLength: 60, dir: "ltr", hint: t("referenceHint") },
                { name: "title", label: tc("title"), type: "text", required: true, minLength: 3, maxLength: 300 },
                { name: "vendor", label: t("vendor"), type: "text", required: true, maxLength: 100, dir: "ltr" },
                { name: "product", label: t("product"), type: "text", maxLength: 100, dir: "ltr" },
                { name: "severity", label: t("severity.label"), type: "select", options: enumOptions(PATCH_SEVERITIES, (k) => t(`severity.${k}`)), defaultValue: "high" },
                { name: "releasedAt", label: t("releasedAt"), type: "date", required: true, defaultValue: today },
                { name: "targetDate", label: t("targetDate"), type: "date", hint: t("targetHint") },
                { name: "ownerId", label: t("owner"), type: "select", emptyOption: tc("noneOption"), options: o.people },
                ...(cis.items.length
                  ? [{ name: "ciIds", label: t("targets"), type: "multiselect" as const, options: cis.items.filter((c) => c.status !== "retired").map((c) => ({ value: c.id, label: `${c.name} (${tci(`class.${c.ciClass}`)})` })) }]
                  : []),
              ]}
            />
          </Panel>
        </div>
      ) : null}

      <FilterChips
        label={t("filterLabel")}
        items={VIEWS.map((v) => ({ href: `/itsm/patches${qs({ view: v === "open" ? undefined : v, q: sp.q })}`, label: t(`view.${v}`), current: v === view }))}
      />
      <SearchForm action="/itsm/patches" q={sp.q} keep={{ view: view === "open" ? undefined : view }} />
      {rows.length === 0 ? (
        <EmptyState icon={<ShieldCheck />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("title")}>
          <THead>
            <tr>
              <TH>{tc("ref")}</TH>
              <TH>{t("reference")}</TH>
              <TH>{tc("title")}</TH>
              <TH>{t("severity.label")}</TH>
              <TH>{tc("status")}</TH>
              <TH>{t("targetDate")}</TH>
              <TH>{t("deployed")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((p) => (
              <TR key={p.id}>
                <TD className="whitespace-nowrap">
                  <Link href={`/itsm/patches/${p.id}`} className="text-accent hover:underline">
                    <bdi className="tabular-nums">{p.ref}</bdi>
                  </Link>
                </TD>
                <TD className="whitespace-nowrap text-sm">
                  <bdi>{p.reference}</bdi>
                </TD>
                <TD>
                  <bdi>{p.title}</bdi>
                  <span className="block text-xs text-muted-foreground">
                    <bdi>{p.vendor}</bdi>
                  </span>
                </TD>
                <TD>
                  <Badge variant={SEVERITY_VARIANT[p.severity]}>{t(`severity.${p.severity}`)}</Badge>
                </TD>
                <TD>
                  <span className="flex flex-wrap gap-1">
                    <Badge variant={PATCH_STATUS_VARIANT[p.status]}>{t(`status.${p.status}`)}</Badge>
                    {p.overdue ? <Badge variant="destructive">{t("overdue")}</Badge> : null}
                    {p.exceptionPending ? <Badge variant="warning">{t("exceptionPending")}</Badge> : null}
                  </span>
                </TD>
                <TD className="whitespace-nowrap text-sm">{day(p.targetDate)}</TD>
                <TD className="whitespace-nowrap text-sm tabular-nums">{t("deployedOf", { deployed: p.deployed, total: p.inScope })}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
