import { hasPermission } from "@murshid/core";
import { DOCUMENT_STATUS_LABELS, KIND_LABELS, listDocuments, listTemplates } from "@murshid/core/templates";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { Section } from "@/components/itsm/parts";
import { DOCUMENT_STATUS_VARIANT } from "@/components/reports/labels";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("studio"))("title") };
}

export default async function StudioPage() {
  const { ctx } = await requirePage("template:read", { tenantWide: true });
  const t = await getTranslations("studio");
  const format = await getFormatter();
  const text = await textPicker();
  const [templates, documents] = await Promise.all([listTemplates(ctx), listDocuments(ctx)]);
  const canManage = hasPermission(ctx, "template:manage");

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Section title={t("documents.title")} className="mb-6">
        {documents.length === 0 ? (
          <EmptyState icon={<FileText />} title={t("documents.empty")} description={canManage ? t("documents.emptyHint") : undefined} />
        ) : (
          <Table scrollLabel={t("documents.title")}>
            <THead>
              <tr>
                <TH>{t("documents.document")}</TH>
                <TH>{t("documents.kind")}</TH>
                <TH>{t("documents.status")}</TH>
                <TH>{t("documents.version")}</TH>
                <TH>{t("documents.owner")}</TH>
                <TH>{t("documents.updated")}</TH>
              </tr>
            </THead>
            <TBody>
              {documents.map((d) => (
                <TR key={d.id}>
                  <TD>
                    <Link href={`/studio/documents/${d.id}`} className="text-accent hover:underline">
                      <bdi className="font-mono text-xs">{d.ref}</bdi> <span>{text(d.title)}</span>
                    </Link>
                  </TD>
                  <TD>{text(KIND_LABELS[d.kind])}</TD>
                  <TD>
                    <Badge variant={DOCUMENT_STATUS_VARIANT[d.status]}>{text(DOCUMENT_STATUS_LABELS[d.status])}</Badge>
                  </TD>
                  <TD className="tabular-nums">
                    {t("documents.versionValue", { current: d.currentVersion })}
                    {d.approvedVersion ? <div className="text-xs text-muted-foreground">{t("documents.approvedVersion", { version: d.approvedVersion })}</div> : null}
                  </TD>
                  <TD>{d.ownerName ? <bdi>{d.ownerName}</bdi> : "—"}</TD>
                  <TD className="whitespace-nowrap">{format.dateTime(d.updatedAt, { dateStyle: "medium" })}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Section>
      <section aria-labelledby="library" className="flex flex-col gap-3">
        <div>
          <h2 id="library" className="text-lg font-semibold text-navy-900">
            {t("library.title")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("library.body")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((tp) => (
            <Card key={tp.id} aria-labelledby={`tpl-${tp.id}`}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle id={`tpl-${tp.id}`} className="min-w-0">
                    <Link href={`/studio/templates/${tp.id}`} className="text-accent hover:underline">
                      {text(tp.title)}
                    </Link>
                  </CardTitle>
                  <Badge variant="muted" className="shrink-0">
                    {text(KIND_LABELS[tp.kind])}
                  </Badge>
                </div>
                <CardDescription>{text(tp.description)}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span>{t("library.meta", { version: tp.currentVersion, placeholders: tp.placeholderCount, documents: tp.documentCount })}</span>
                {tp.controlRefs.length ? (
                  <span>
                    {t("library.controls")} <bdi dir="ltr">{tp.controlRefs.join(", ")}</bdi>
                  </span>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
