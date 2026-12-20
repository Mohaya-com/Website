import { hasPermission } from "@murshid/core";
import { listArticles } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { saveArticleAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { articleFieldSpecs } from "@/components/itsm/article-fields";
import { ARTICLE_STATUS_VARIANT } from "@/components/itsm/labels";
import { FilterChips, Panel, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.kb"))("title") };
}

const VIEWS = ["published", "draft", "review", "retired", "all"] as const;
type View = (typeof VIEWS)[number];

export default async function KbPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const { ctx } = await requirePage("itsm.kb:read", { tenantWide: true });
  const sp = await searchParams;
  const editor = hasPermission(ctx, "itsm.kb:manage");
  const view: View = editor && VIEWS.includes(sp.view as View) ? (sp.view as View) : "published";
  const t = await getTranslations("itsm.kb");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const rows = await listArticles(ctx, { q: sp.q, ...(view === "review" ? { status: "published", reviewDue: true } : { status: view }) });
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      {editor ? (
        <div className="mb-6">
          <Panel title={t("new")}>
            <ActionForm action={saveArticleAction.bind(null, null)} fields={articleFieldSpecs(t, tc)} submitLabel={t("create")} variant="accent" columns={2} />
          </Panel>
        </div>
      ) : null}
      {editor ? (
        <FilterChips
          label={t("filterLabel")}
          items={VIEWS.map((v) => ({ href: `/itsm/kb${qs({ view: v === "published" ? undefined : v, q: sp.q })}`, label: t(`view.${v}`), current: v === view }))}
        />
      ) : null}
      <SearchForm action="/itsm/kb" q={sp.q} keep={{ view: view === "published" ? undefined : view }} />
      {rows.length === 0 ? (
        <EmptyState icon={<BookOpen />} title={t("empty")} />
      ) : (
        <Table scrollLabel={t("title")}>
          <THead>
            <tr>
              <TH>{tc("ref")}</TH>
              <TH>{tc("title")}</TH>
              <TH>{tc("category")}</TH>
              {editor ? <TH>{tc("status")}</TH> : null}
              <TH>{t("views")}</TH>
              <TH>{t("updated")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((a) => (
              <TR key={a.id}>
                <TD className="whitespace-nowrap tabular-nums">
                  <bdi>{a.ref}</bdi>
                </TD>
                <TD>
                  <Link href={`/itsm/kb/${a.id}`} className="text-accent hover:underline" lang={a.language}>
                    <bdi>{a.title}</bdi>
                  </Link>
                  {a.reviewDue ? (
                    <span className="ms-2">
                      <Badge variant="warning">{t("reviewDue")}</Badge>
                    </span>
                  ) : null}
                </TD>
                <TD className="text-sm">{a.category ? <bdi>{a.category}</bdi> : "—"}</TD>
                {editor ? (
                  <TD>
                    <Badge variant={ARTICLE_STATUS_VARIANT[a.status]}>{t(`status.${a.status}`)}</Badge>
                  </TD>
                ) : null}
                <TD className="tabular-nums text-sm">{a.views}</TD>
                <TD className="whitespace-nowrap text-sm">{format.dateTime(new Date(a.updatedAt), { dateStyle: "medium" })}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
