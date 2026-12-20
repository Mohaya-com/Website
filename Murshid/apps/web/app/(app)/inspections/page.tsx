import { hasPermission } from "@murshid/core";
import { inspectionOptions, listInspections, RATING_LABELS } from "@murshid/core/inspection";
import { Alert, Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { SearchCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { startInspectionAction } from "@/app/(app)/inspections/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { Section } from "@/components/itsm/parts";
import { INSPECTION_STATUS_VARIANT, RATING_VARIANT } from "@/components/reports/labels";
import { pageContext } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { redirect } from "next/navigation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("inspections"))("title") };
}

export default async function InspectionsPage() {
  const { ctx } = await pageContext();
  const canRun = hasPermission(ctx, "inspection:run");
  if (!canRun && !hasPermission(ctx, "report:read")) redirect("/forbidden");
  const t = await getTranslations("inspections");
  const format = await getFormatter();
  const text = await textPicker();
  const [rows, options] = await Promise.all([listInspections(ctx), canRun ? inspectionOptions(ctx) : Promise.resolve([])]);
  const pct = (v: number | null) => (v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 }));

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Alert className="mb-4">{t("disclaimer")}</Alert>
      {canRun && options.length ? (
        <Section title={t("start.title")} className="mb-6">
          <p className="mb-3 text-xs text-muted-foreground">{t("start.hint")}</p>
          <ActionForm
            action={startInspectionAction}
            submitLabel={t("start.submit")}
            columns={2}
            fields={[
              {
                name: "frameworkId",
                label: t("start.framework"),
                type: "select",
                required: true,
                options: options.map((f) => ({ value: f.id, label: `${f.code} · ${text(f.name)}` })),
              },
              {
                name: "domainId",
                label: t("start.domain"),
                type: "select",
                emptyOption: t("start.wholeFramework"),
                options: options.flatMap((f) => f.domains.map((d) => ({ value: d.id, label: `${d.code} ${text(d.title)}`.trim() }))),
                filterBy: { field: "frameworkId", map: Object.fromEntries(options.map((f) => [f.id, f.domains.map((d) => d.id)])) },
              },
            ]}
          />
        </Section>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState icon={<SearchCheck />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("title")}>
          <THead>
            <tr>
              <TH>{t("list.inspection")}</TH>
              <TH>{t("list.status")}</TH>
              <TH>{t("list.readiness")}</TH>
              <TH>{t("list.answered")}</TH>
              <TH>{t("list.gaps")}</TH>
              <TH>{t("list.started")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link href={`/inspections/${r.id}`} className="text-accent hover:underline">
                    <bdi className="font-mono text-xs">{r.ref}</bdi> <span>{text(r.scope)}</span>
                  </Link>
                </TD>
                <TD>
                  <Badge variant={INSPECTION_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>
                </TD>
                <TD>
                  {r.rating ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="tabular-nums">{pct(r.readiness)}</span>
                      <Badge variant={RATING_VARIANT[r.rating]}>{text(RATING_LABELS[r.rating])}</Badge>
                    </span>
                  ) : (
                    "—"
                  )}
                </TD>
                <TD className="tabular-nums">{t("list.answeredValue", { answered: r.answered, items: r.items })}</TD>
                <TD className="tabular-nums">{r.gaps}</TD>
                <TD className="whitespace-nowrap">
                  {format.dateTime(r.createdAt, { dateStyle: "medium" })}
                  {r.startedByName ? (
                    <div className="text-xs text-muted-foreground">
                      <bdi>{r.startedByName}</bdi>
                    </div>
                  ) : null}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
