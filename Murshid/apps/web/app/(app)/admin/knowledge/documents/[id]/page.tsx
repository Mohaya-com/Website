import { NotFoundError } from "@murshid/core";
import { aiStatus } from "@murshid/core/ai";
import { getDocument } from "@murshid/core/knowledge";
import { Alert, Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { confirmTagsAction, suggestTagsAction } from "@/app/(app)/admin/knowledge/actions";
import { ActionButton } from "@/components/action-button";
import { ChunkTags } from "@/components/admin/chunk-tags";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(id: string) {
  const page = await requirePage("knowledge:manage");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return { ...page, ...(await getDocument(page.ctx, id)) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await load((await params).id)).document.title };
}

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, document: d, chunks } = await load((await params).id);
  const t = await getTranslations("knowledge");
  const ta = await getTranslations("assessments");
  const tai = await getTranslations("advisor");
  const format = await getFormatter();
  const text = await textPicker();
  const suggested = chunks.filter((c) => c.tagStatus === "suggested" && c.controlKeys.length).length;

  return (
    <>
      <nav aria-label={t("title")} className="mb-2 text-sm">
        <Link href={`/admin/knowledge/${d.sourceId}`} className="text-accent hover:underline">
          ← {text(d.sourceTitle)}
        </Link>
      </nav>
      <PageHeader
        title={d.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span dir="ltr">{d.fileName}</span>
            <Badge variant={d.status === "ready" ? "success" : d.status === "failed" ? "destructive" : "muted"}>{ta(`docStatus.${d.status}`)}</Badge>
            <span>{ta("passages", { count: d.chunkCount })}</span>
            {d.pageCount ? <span>{t("pagesCount", { count: d.pageCount })}</span> : null}
            <span>{format.dateTime(d.createdAt, { dateStyle: "medium" })}</span>
          </span>
        }
        actions={
          d.editable ? (
            <>
              <ActionButton action={suggestTagsAction.bind(null, d.id)} variant="outline" pendingLabel={tai("thinking")} disabled={!aiStatus(ctx).available}>
                {t("suggestTags")}
              </ActionButton>
              {suggested > 0 ? (
                <ActionButton action={confirmTagsAction.bind(null, d.id)} variant="accent">
                  {t("confirmTags", { count: suggested })}
                </ActionButton>
              ) : null}
            </>
          ) : null
        }
      />
      {d.licence === "summary_only" ? (
        <Alert tone="warning" className="mb-4">
          {t("summaryStored")}
        </Alert>
      ) : null}
      {d.error ? (
        <Alert tone="error" className="mb-4">
          {d.error}
        </Alert>
      ) : null}
      <ol className="flex flex-col gap-3">
        {chunks.map((c) => (
          <li key={c.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-semibold tabular-nums">#{c.ordinal + 1}</span>
              {c.sectionPath ? <span>{c.sectionPath}</span> : null}
              {c.pageStart != null ? <span>{t("pageN", { page: c.pageStart })}</span> : null}
              {c.kind === "summary" ? <Badge variant="warning">{t("summaryKind")}</Badge> : null}
              <Badge variant={c.tagStatus === "confirmed" ? "success" : "muted"}>{t(`tagStatus.${c.tagStatus}`)}</Badge>
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed" dir="auto">
              {c.content}
            </p>
            {d.editable ? (
              <ChunkTags chunkId={c.id} keys={c.controlKeys} ordinal={c.ordinal} />
            ) : (
              <p className="text-xs" dir="ltr">
                {c.controlKeys.join(", ") || "—"}
              </p>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}
