import { listFrameworkImports } from "@murshid/core/frameworks";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@murshid/ui";
import { History } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PackUpload } from "@/components/admin/pack-upload";
import { requirePage } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("admin.frameworks"))("title") };
}

export default async function FrameworkPacksPage() {
  const { ctx } = await requirePage("framework:import");
  const t = await getTranslations("admin.frameworks");
  const format = await getFormatter();
  const imports = await listFrameworkImports(ctx);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Card className="mb-6">
        <CardContent className="pt-6">
          <PackUpload />
          <p className="mt-4 text-xs text-muted-foreground">{t("globalNote")}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("history")}</CardTitle>
        </CardHeader>
        <CardContent>
          {imports.length === 0 ? (
            <EmptyState icon={<History />} title={t("history")} />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>{t("when")}</TH>
                  <TH>{t("file_name")}</TH>
                  <TH>{t("result")}</TH>
                  <TH>{t("added")}</TH>
                  <TH>{t("changed")}</TH>
                  <TH>{t("removed")}</TH>
                </TR>
              </THead>
              <TBody>
                {imports.map((i) => (
                  <TR key={i.id}>
                    <TD className="whitespace-nowrap">
                      {format.dateTime(i.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                    </TD>
                    <TD>
                      <code className="text-xs" dir="ltr">
                        {i.fileName}
                      </code>
                      <div className="text-xs text-muted-foreground" dir="ltr">
                        {i.code} {i.version}
                      </div>
                    </TD>
                    <TD>
                      <span className="flex flex-wrap gap-1">
                        <Badge variant="default">{t(`mode.${i.mode}`)}</Badge>
                        {i.dryRun ? <Badge variant="muted">{t("dryRunBadge")}</Badge> : null}
                      </span>
                    </TD>
                    <TD className="tabular-nums">{format.number(i.added)}</TD>
                    <TD className="tabular-nums">{format.number(i.changed)}</TD>
                    <TD className="tabular-nums">{format.number(i.removed)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
