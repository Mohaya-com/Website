import { hasPermission } from "@murshid/core";
import { cmdbHealth, itsmOptions, listCis } from "@murshid/core/itsm";
import { CI_CLASSES, type CiClass } from "@murshid/shared";
import { Badge, buttonVariants, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Network } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { saveCiAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { ciFieldSpecs } from "@/components/itsm/ci-fields";
import { CRITICALITY_VARIANT } from "@/components/itsm/labels";
import { formOptions } from "@/components/itsm/options";
import { FilterChips, Pager, Panel, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.cmdb"))("title") };
}

const VIEWS = ["all", "stale", "noOwner"] as const;
type View = (typeof VIEWS)[number];
const PAGE_SIZE = 50;

export default async function CmdbPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; class?: string; page?: string }> }) {
  const { ctx } = await requirePage("itsm.cmdb:read", { tenantWide: true });
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "all";
  const ciClass = CI_CLASSES.includes(sp.class as CiClass) ? (sp.class as CiClass) : undefined;
  const page = Math.max(1, Number(sp.page) || 1);
  const t = await getTranslations("itsm.cmdb");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const text = await textPicker();
  const manage = hasPermission(ctx, "itsm.cmdb:manage");
  const [{ items, total }, health, options] = await Promise.all([
    listCis(ctx, { q: sp.q, ciClass, page, pageSize: PAGE_SIZE, stale: view === "stale" || undefined, noOwner: view === "noOwner" || undefined }),
    cmdbHealth(ctx),
    manage ? itsmOptions(ctx) : null,
  ]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  const pct = (n: number, d: number) => (d ? format.number(n / d, { style: "percent", maximumFractionDigits: 0 }) : "—");
  const base = { view: view === "all" ? undefined : view, q: sp.q, class: ciClass };
  const stats: Array<[string, string, string]> = [
    [t("health.total"), String(health.total), t("health.totalHint")],
    [t("health.owners"), pct(health.withOwner, health.total), t("health.ownersHint")],
    [t("health.reconciled"), pct(health.reconciled, health.discoverable), t("health.reconciledHint")],
    [t("health.mapped"), pct(health.servicesMapped, health.services), t("health.mappedHint")],
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          manage ? (
            <Link href="/itsm/cmdb/reconcile" className={buttonVariants({ variant: "outline" })}>
              {t("reconcile.title")}
            </Link>
          ) : null
        }
      />
      <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value, hint]) => (
          <div key={label} className="rounded-lg border border-border bg-surface p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">{hint}</dd>
          </div>
        ))}
      </dl>
      {o ? (
        <div className="mb-6">
          <Panel title={t("new")}>
            <ActionForm action={saveCiAction.bind(null, null)} fields={ciFieldSpecs({ t, tc, people: o.people, groups: o.groups })} submitLabel={t("create")} variant="accent" columns={2} />
          </Panel>
        </div>
      ) : null}
      <FilterChips label={t("filterLabel")} items={VIEWS.map((v) => ({ href: `/itsm/cmdb${qs({ ...base, view: v === "all" ? undefined : v })}`, label: t(`view.${v}`), current: v === view }))} />
      <FilterChips
        label={t("classFilter")}
        items={[
          { href: `/itsm/cmdb${qs({ ...base, class: undefined })}`, label: t("allClasses"), current: !ciClass },
          ...health.byClass.map((c) => ({ href: `/itsm/cmdb${qs({ ...base, class: c.ciClass })}`, label: `${t(`class.${c.ciClass}`)} (${c.count})`, current: c.ciClass === ciClass })),
        ]}
      />
      <SearchForm action="/itsm/cmdb" q={sp.q} keep={{ view: base.view, class: ciClass }} />
      {items.length === 0 ? (
        <EmptyState icon={<Network />} title={t("empty")} />
      ) : (
        <>
          <Table scrollLabel={t("title")}>
            <THead>
              <tr>
                <TH>{t("name")}</TH>
                <TH>{t("classLabel")}</TH>
                <TH>{t("environmentLabel")}</TH>
                <TH>{t("criticalityLabel")}</TH>
                <TH>{tc("status")}</TH>
                <TH>{t("owner")}</TH>
                <TH>{t("supportGroup")}</TH>
                <TH>{t("lastReconciled")}</TH>
              </tr>
            </THead>
            <TBody>
              {items.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/itsm/cmdb/${c.id}`} className="text-accent hover:underline">
                      <bdi>{c.name}</bdi>
                    </Link>
                    {c.securityRelevant ? (
                      <span className="ms-2">
                        <Badge variant="warning">{t("securityShort")}</Badge>
                      </span>
                    ) : null}
                  </TD>
                  <TD className="text-sm">{t(`class.${c.ciClass}`)}</TD>
                  <TD className="text-sm">{t(`environment.${c.environment}`)}</TD>
                  <TD>
                    <Badge variant={CRITICALITY_VARIANT[c.criticality]}>{t(`criticality.${c.criticality}`)}</Badge>
                  </TD>
                  <TD className="text-sm">{t(`status.${c.status}`)}</TD>
                  <TD className="text-sm">{c.ownerName ? <bdi>{c.ownerName}</bdi> : <span className="text-destructive">{t("noOwner")}</span>}</TD>
                  <TD className="text-sm">{c.supportGroupName ? text(c.supportGroupName) : "—"}</TD>
                  <TD className="whitespace-nowrap text-sm">
                    {c.lastReconciledAt ? format.dateTime(new Date(c.lastReconciledAt), { dateStyle: "medium" }) : "—"}
                    {c.lastReconciledAt && !c.reconciled ? (
                      <span className="ms-1">
                        <Badge variant="warning">{t("stale")}</Badge>
                      </span>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager page={page} pageSize={PAGE_SIZE} total={total} href={(p) => `/itsm/cmdb${qs({ ...base, page: p > 1 ? p : undefined })}`} />
        </>
      )}
    </>
  );
}
