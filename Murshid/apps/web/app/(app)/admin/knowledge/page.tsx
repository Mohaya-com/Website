import { listSources } from "@murshid/core/knowledge";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Library } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { SourceForm } from "@/components/admin/source-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("knowledge"))("title") };
}

export default async function KnowledgePage() {
  const { ctx } = await requirePage("knowledge:manage");
  const t = await getTranslations("knowledge");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const sources = await listSources(ctx);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        {sources.length === 0 ? (
          <EmptyState icon={<Library />} title={t("noSources")} description={t("noSourcesHint")} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>{t("source")}</TH>
                <TH>{t("licence")}</TH>
                <TH>{t("scope")}</TH>
                <TH>{t("documents")}</TH>
                <TH>{t("passagesCol")}</TH>
              </tr>
            </THead>
            <TBody>
              {sources.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/admin/knowledge/${s.id}`} className="font-medium text-accent hover:underline">
                      {text(s.title)}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      <code>{s.code}</code>
                      {s.publisher ? ` · ${text(s.publisher)}` : ""}
                    </p>
                  </TD>
                  <TD>
                    <Badge variant={s.licence === "summary_only" ? "warning" : "outline"}>{t(`licences.${s.licence}`)}</Badge>
                  </TD>
                  <TD>{s.scope === "global" ? tc("global") : tc("tenantOwned")}</TD>
                  <TD className="tabular-nums">{format.number(s.documentCount)}</TD>
                  <TD className="tabular-nums">{format.number(s.chunkCount)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <SourceForm />
      </div>
    </>
  );
}
