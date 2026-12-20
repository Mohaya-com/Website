import { NotFoundError } from "@murshid/core";
import { getArticle } from "@murshid/core/itsm";
import { Badge, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { saveArticleAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { articleFieldSpecs } from "@/components/itsm/article-fields";
import { ARTICLE_STATUS_VARIANT, isId } from "@/components/itsm/labels";
import { BackLink, Facts, Panel, Section } from "@/components/itsm/parts";
import { requirePage } from "@/lib/context";

/** Cached per request: the metadata and the page share one read. */
const load = cache(async (id: string) => {
  const page = await requirePage("itsm.kb:read", { tenantWide: true });
  if (!isId(id)) notFound();
  try {
    return { ...page, article: await getArticle(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { article } = await load(id);
  return { title: `${article.ref} · ${article.title}` };
}

export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { article: a } = await load((await params).id);
  const t = await getTranslations("itsm.kb");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const day = (iso: string | null) => (iso ? format.dateTime(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso), { dateStyle: "medium" }) : "—");
  return (
    <>
      <BackLink href="/itsm/kb" label={tc("back")} />
      <PageHeader
        title={
          <span>
            <span className="me-2">
              <bdi className="tabular-nums text-muted-foreground">{a.ref}</bdi>
            </span>
            <bdi>{a.title}</bdi>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={ARTICLE_STATUS_VARIANT[a.status]}>{t(`status.${a.status}`)}</Badge>
            {a.reviewDue ? <Badge variant="warning">{t("reviewDue")}</Badge> : null}
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Section title={t("body")}>
            <div className="whitespace-pre-line text-sm leading-7" lang={a.language} dir={a.language === "ar" ? "rtl" : "ltr"}>
              {a.body}
            </div>
          </Section>
          {a.canEdit ? (
            <Section title={tc("edit")}>
              <Panel title={t("editHint")}>
                <ActionForm action={saveArticleAction.bind(null, a.id)} fields={articleFieldSpecs(t, tc, a)} submitLabel={tc("save")} successMessage={tc("saved")} columns={2} />
              </Panel>
            </Section>
          ) : null}
        </div>
        <div className="flex flex-col gap-6">
          <Section title={tc("details")}>
            <Facts
              className="sm:grid-cols-1"
              items={[
                [tc("category"), a.category ? <bdi>{a.category}</bdi> : "—"],
                [t("language"), t(`lang.${a.language}`)],
                [t("author"), a.authorName ? <bdi>{a.authorName}</bdi> : "—"],
                [t("published"), day(a.publishedAt)],
                [t("reviewDate"), day(a.reviewDate)],
                [t("views"), String(a.views)],
              ]}
            />
          </Section>
          {a.links.length ? (
            <Section title={t("links")}>
              <ul className="flex flex-col gap-1 text-sm">
                {a.links.map((l) => (
                  <li key={l.id}>
                    <Link href={`/itsm/${l.recordType === "incident" ? "incidents" : "problems"}/${l.id}`} className="text-accent hover:underline">
                      <span className="me-1">
                        <bdi className="tabular-nums">{l.ref}</bdi>
                      </span>
                      <bdi>{l.title}</bdi>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      </div>
    </>
  );
}
