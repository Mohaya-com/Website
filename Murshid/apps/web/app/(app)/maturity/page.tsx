import { maturityHeatmap } from "@murshid/core/assessment";
import { listFrameworks } from "@murshid/core/frameworks";
import { hasPermission } from "@murshid/core";
import { Button, Card, CardContent, EmptyState, Label, PageHeader, Select, Stat } from "@murshid/ui";
import { ArrowDown, ArrowUp, Grid3x3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { levelStyle } from "@/components/level-badge";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("maturity"))("title") };
}

const UUID = /^[0-9a-f-]{36}$/i;

export default async function MaturityPage({
  searchParams,
}: {
  searchParams: Promise<{ framework?: string; department?: string; owner?: string }>;
}) {
  const { ctx } = await requirePage("assessment:read");
  const sp = await searchParams;
  const t = await getTranslations("maturity");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const frameworks = hasPermission(ctx, "framework:read") ? (await listFrameworks(ctx)).filter((f) => !f.isStub) : [];
  const frameworkId = sp.framework && UUID.test(sp.framework) ? sp.framework : frameworks[0]?.id;
  if (!frameworkId)
    return (
      <>
        <PageHeader title={t("title")} />
        <EmptyState icon={<Grid3x3 />} title={t("noFramework")} />
      </>
    );
  const map = await maturityHeatmap(ctx, frameworkId, {
    departmentId: sp.department && UUID.test(sp.department) ? sp.department : null,
    ownerId: sp.owner && UUID.test(sp.owner) ? sp.owner : null,
  });
  const lvl = (n: number | null) => (n == null ? t("notAssessed") : t("levelShort", { level: n }));
  const pct = (x: number | null) => (x == null ? "—" : format.number(x, { style: "percent", maximumFractionDigits: 0 }));

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle", { method: t(`method.${map.aggregation}`) })} />
      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-framework">{t("framework")}</Label>
          <Select id="f-framework" name="framework" defaultValue={frameworkId} className="min-w-56">
            {frameworks.map((f) => (
              <option key={f.id} value={f.id}>
                {f.code} · {text(f.name)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-department">{t("department")}</Label>
          <Select id="f-department" name="department" defaultValue={sp.department ?? ""} className="min-w-44">
            <option value="">{tc("all")}</option>
            {map.filters.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {text(d.name)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="f-owner">{t("owner")}</Label>
          <Select id="f-owner" name="owner" defaultValue={sp.owner ?? ""} className="min-w-44">
            <option value="">{tc("all")}</option>
            {map.filters.owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="outline">
          {tc("apply")}
        </Button>
      </form>

      <Card className="mb-6">
        <CardContent className="grid grid-cols-2 gap-4 pt-6 sm:grid-cols-4">
          <Stat label={t("overall")} value={map.overall.level == null ? "—" : format.number(map.overall.level)} hint={t("outOf5")} />
          <Stat label={t("atTarget")} value={pct(map.overall.atTarget)} />
          <Stat label={t("assessed")} value={`${format.number(map.overall.assessed)} / ${format.number(map.overall.total)}`} />
          <Stat label={t("target")} value={map.overall.target == null ? "—" : format.number(map.overall.target)} />
        </CardContent>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs" aria-label={t("legend")}>
        <span className="text-muted-foreground">{t("legend")}:</span>
        {[null, 0, 1, 2, 3, 4, 5].map((n) => (
          <span key={String(n)} className={`rounded-sm border px-2 py-0.5 font-medium ${levelStyle(n)}`}>
            {lvl(n)}
          </span>
        ))}
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <ArrowUp aria-hidden className="size-3" /> / <ArrowDown aria-hidden className="size-3" /> {t("driftLegend")}
        </span>
      </div>

      <div className="flex flex-col gap-4">
        {map.domains.map((d) => (
          <section key={d.id} aria-labelledby={`hm-${d.code}`} className="rounded-lg border border-border bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 id={`hm-${d.code}`} className="flex items-center gap-2 font-semibold text-navy-900">
                <code>{d.code}</code> {text(d.title) || tc("untitled")}
              </h2>
              <span className="text-sm text-muted-foreground">
                {t("domainSummary", {
                  level: d.aggregate.level == null ? "—" : format.number(d.aggregate.level),
                  atTarget: pct(d.aggregate.atTarget),
                })}
              </span>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
              {d.controls.map((c) => (
                <li key={c.controlId}>
                  <Link
                    href={`/maturity/controls/${c.controlId}`}
                    title={text(c.title) || undefined}
                    className={`flex h-full flex-col gap-1 rounded-md border px-2 py-1.5 text-xs hover:ring-2 hover:ring-ring ${levelStyle(c.level)}`}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <code className="font-semibold">{c.code}</code>
                      {c.drift === "above" ? (
                        <ArrowUp aria-label={t("driftAbove")} className="size-3" />
                      ) : c.drift === "below" ? (
                        <ArrowDown aria-label={t("driftBelow")} className="size-3" />
                      ) : null}
                    </span>
                    <span>{lvl(c.level)}</span>
                    <span className="opacity-80">{t("targetShort", { level: c.target })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
