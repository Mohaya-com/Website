import { hasPermission } from "@murshid/core";
import { listFrameworks } from "@murshid/core/frameworks";
import { listUpdates, REGULATORY_STATUS_LABELS } from "@murshid/core/regulatory";
import { Alert, Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Landmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { registerUpdateAction } from "@/app/(app)/regulatory/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { Panel, Section } from "@/components/itsm/parts";
import { REGULATORY_STATUS_VARIANT } from "@/components/reports/labels";
import { TextStatusBadge } from "@/components/text-status";
import { pageContext } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("regulatory"))("title") };
}

export default async function RegulatoryPage() {
  const { ctx } = await pageContext();
  const canManage = hasPermission(ctx, "regulatory:manage");
  if (!canManage && !hasPermission(ctx, "report:read")) redirect("/forbidden");
  const t = await getTranslations("regulatory");
  const format = await getFormatter();
  const text = await textPicker();
  const [rows, frameworks] = await Promise.all([listUpdates(ctx), canManage && hasPermission(ctx, "framework:read") ? listFrameworks(ctx) : Promise.resolve([])]);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Alert className="mb-4">{t("disclaimer")}</Alert>
      {canManage ? (
        <Section title={t("register.title")} className="mb-6">
          <Panel title={t("register.open")}>
            <ActionForm
              action={registerUpdateAction}
              submitLabel={t("register.submit")}
              columns={2}
              fields={[
                { name: "issuer", label: t("register.issuer"), type: "text", required: true, minLength: 2, maxLength: 200, defaultValue: t("register.defaultIssuer"), dir: "auto" },
                { name: "referenceNumber", label: t("register.reference"), type: "text", maxLength: 100, dir: "auto", hint: t("register.referenceHint") },
                { name: "titleAr", label: t("register.titleAr"), type: "text", maxLength: 500, dir: "auto" },
                { name: "titleEn", label: t("register.titleEn"), type: "text", maxLength: 500, dir: "auto" },
                { name: "summaryAr", label: t("register.summaryAr"), type: "textarea", rows: 4, maxLength: 6000, dir: "auto" },
                { name: "summaryEn", label: t("register.summaryEn"), type: "textarea", rows: 4, maxLength: 6000, dir: "auto", hint: t("register.summaryHint") },
                { name: "issuedOn", label: t("register.issuedOn"), type: "date", required: true },
                { name: "effectiveOn", label: t("register.effectiveOn"), type: "date" },
                {
                  name: "frameworkId",
                  label: t("register.framework"),
                  type: "select",
                  emptyOption: t("register.anyFramework"),
                  options: frameworks.filter((f) => !f.isStub).map((f) => ({ value: f.id, label: `${f.code} · ${text(f.name)}` })),
                },
                {
                  name: "textStatus",
                  label: t("register.textStatus"),
                  type: "select",
                  defaultValue: "working",
                  hint: t("register.textStatusHint"),
                  options: [
                    { value: "working", label: t("textStatus.working") },
                    { value: "official", label: t("textStatus.official") },
                    { value: "pending", label: t("textStatus.pending") },
                  ],
                },
              ]}
            />
          </Panel>
        </Section>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState icon={<Landmark />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("title")}>
          <THead>
            <tr>
              <TH>{t("list.update")}</TH>
              <TH>{t("list.issuer")}</TH>
              <TH>{t("list.dates")}</TH>
              <TH>{t("list.status")}</TH>
              <TH>{t("list.impacts")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD>
                  <Link href={`/regulatory/${r.id}`} className="text-accent hover:underline">
                    <bdi className="font-mono text-xs">{r.ref}</bdi> <span>{text(r.title)}</span>
                  </Link>
                  <div className="mt-1">
                    <TextStatusBadge status={r.textStatus as "official" | "working" | "pending"} />
                  </div>
                </TD>
                <TD>
                  <bdi>{r.issuer}</bdi>
                  {r.referenceNumber ? (
                    <div className="text-xs text-muted-foreground">
                      <bdi>{r.referenceNumber}</bdi>
                    </div>
                  ) : null}
                </TD>
                <TD className="whitespace-nowrap text-xs">
                  {t("list.issued", { date: date(r.issuedOn) })}
                  {r.effectiveOn ? <div>{t("list.effective", { date: date(r.effectiveOn) })}</div> : null}
                </TD>
                <TD>
                  <Badge variant={REGULATORY_STATUS_VARIANT[r.status]}>{text(REGULATORY_STATUS_LABELS[r.status])}</Badge>
                </TD>
                <TD className="text-xs tabular-nums">{t("list.impactsValue", { accepted: r.accepted, impacts: r.impacts, tasks: r.tasks })}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
