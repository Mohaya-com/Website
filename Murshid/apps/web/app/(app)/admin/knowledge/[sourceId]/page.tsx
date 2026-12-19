import { listDocuments, listSources } from "@murshid/core/knowledge";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { deleteDocumentAction, updateLicenceAction, uploadDocumentAction } from "@/app/(app)/admin/knowledge/actions";
import { ActionButton } from "@/components/action-button";
import { UPLOAD_ACCEPT } from "@/components/assessments/labels";
import { UploadForm } from "@/components/assessments/upload-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(sourceId: string) {
  const page = await requirePage("knowledge:manage");
  if (!/^[0-9a-f-]{36}$/i.test(sourceId)) notFound();
  const source = (await listSources(page.ctx)).find((s) => s.id === sourceId);
  if (!source) notFound();
  return { ...page, source };
}

export async function generateMetadata({ params }: { params: Promise<{ sourceId: string }> }): Promise<Metadata> {
  const { source } = await load((await params).sourceId);
  return { title: (await textPicker())(source.title) };
}

const LICENCES = ["internal", "public", "licensed", "summary_only"] as const;

export default async function SourcePage({ params }: { params: Promise<{ sourceId: string }> }) {
  const { ctx, source } = await load((await params).sourceId);
  const t = await getTranslations("knowledge");
  const ta = await getTranslations("assessments");
  const format = await getFormatter();
  const text = await textPicker();
  const documents = await listDocuments(ctx, source.id);
  const editable = source.scope === "tenant";

  return (
    <>
      <nav aria-label={t("title")} className="mb-2 text-sm">
        <Link href="/admin/knowledge" className="text-accent hover:underline">
          ← {t("title")}
        </Link>
      </nav>
      <PageHeader
        title={text(source.title)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <code className="text-xs">{source.code}</code>
            {source.publisher ? <span>{text(source.publisher)}</span> : null}
            <Badge variant={source.licence === "summary_only" ? "warning" : "outline"}>{t(`licences.${source.licence}`)}</Badge>
            {source.frameworkCodes.map((c) => (
              <Badge key={c} variant="muted">
                {c}
              </Badge>
            ))}
          </span>
        }
      />
      <Alert tone={source.licence === "summary_only" ? "warning" : "info"} className="mb-6">
        {t(`licenceHint.${source.licence}`)}
      </Alert>
      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section aria-labelledby="docs" className="flex flex-col gap-2">
          <h2 id="docs" className="font-semibold text-navy-900">
            {t("documents")}
          </h2>
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noDocuments")}</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>{t("docTitle")}</TH>
                  <TH>{t("statusCol")}</TH>
                  <TH>{t("passagesCol")}</TH>
                  <TH>{t("suggestedTags")}</TH>
                  <TH>{t("added")}</TH>
                  {editable ? <TH>{t("actions")}</TH> : null}
                </tr>
              </THead>
              <TBody>
                {documents.map((d) => (
                  <TR key={d.id}>
                    <TD>
                      <Link href={`/admin/knowledge/documents/${d.id}`} className="font-medium text-accent hover:underline">
                        {d.title}
                      </Link>
                      <p className="text-xs text-muted-foreground" dir="ltr">
                        {d.fileName} · {format.number(Math.round(d.sizeBytes / 1024))} KB
                      </p>
                      {d.error ? <p className="text-xs text-destructive">{d.error}</p> : null}
                    </TD>
                    <TD>
                      <Badge variant={d.status === "ready" ? "success" : d.status === "failed" ? "destructive" : "muted"}>
                        {ta(`docStatus.${d.status}`)}
                      </Badge>
                    </TD>
                    <TD className="tabular-nums">{format.number(d.chunkCount)}</TD>
                    <TD className="tabular-nums">{d.suggestedChunks ? <Badge variant="warning">{format.number(d.suggestedChunks)}</Badge> : "—"}</TD>
                    <TD>{format.dateTime(d.createdAt, { dateStyle: "medium" })}</TD>
                    {editable ? (
                      <TD>
                        <ActionButton action={deleteDocumentAction.bind(null, d.id)} variant="ghost" size="sm" confirmText={t("deleteConfirm")}>
                          {t("delete")}
                          <span className="sr-only">: {d.title}</span>
                        </ActionButton>
                      </TD>
                    ) : null}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </section>
        {editable ? (
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("upload")}</CardTitle>
              </CardHeader>
              <CardContent>
                <UploadForm action={uploadDocumentAction.bind(null, source.id)} accept={UPLOAD_ACCEPT} idPrefix="doc" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t("licence")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {LICENCES.filter((l) => l !== source.licence).map((l) => (
                  <ActionButton key={l} action={updateLicenceAction.bind(null, source.id, l)} variant="outline" size="sm" confirmText={t("licenceConfirm")}>
                    {t("switchTo", { licence: t(`licences.${l}`) })}
                  </ActionButton>
                ))}
              </CardContent>
            </Card>
          </div>
        ) : (
          <Alert tone="info">{t("globalReadOnly")}</Alert>
        )}
      </div>
    </>
  );
}
