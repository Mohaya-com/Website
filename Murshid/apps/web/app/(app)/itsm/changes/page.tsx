import { hasPermission } from "@murshid/core";
import { listChanges } from "@murshid/core/itsm";
import { Badge, buttonVariants, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { GitPullRequestArrow } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { CHANGE_STATUS_VARIANT, RISK_VARIANT } from "@/components/itsm/labels";
import { FilterChips, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.change"))("list.title") };
}

const VIEWS = ["open", "awaiting", "all"] as const;
type View = (typeof VIEWS)[number];

export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const { ctx } = await requirePage("itsm.change:read", { tenantWide: true });
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "open";
  const t = await getTranslations("itsm.change");
  const tc = await getTranslations("itsm.common");
  const format = await getFormatter();
  const rows = await listChanges(ctx, { status: view === "all" ? "all" : "open", awaitingMe: view === "awaiting", q: sp.q });
  const when = (iso: string | null) => (iso ? format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" }) : "—");
  return (
    <>
      <PageHeader
        title={t("list.title")}
        description={t("list.subtitle")}
        actions={
          hasPermission(ctx, "itsm.change:manage") ? (
            <Link href="/itsm/changes/new" className={buttonVariants({ variant: "accent" })}>
              {t("list.new")}
            </Link>
          ) : null
        }
      />
      <FilterChips
        label={t("list.filterLabel")}
        items={VIEWS.map((v) => ({ href: `/itsm/changes${qs({ view: v === "open" ? undefined : v, q: sp.q })}`, label: t(`list.view.${v}`), current: v === view }))}
      />
      <SearchForm action="/itsm/changes" q={sp.q} keep={{ view: view === "open" ? undefined : view }} />
      {rows.length === 0 ? (
        <EmptyState icon={<GitPullRequestArrow />} title={t("list.empty")} />
      ) : (
        <Table scrollLabel={t("list.title")}>
          <THead>
            <tr>
              <TH>{tc("ref")}</TH>
              <TH>{tc("title")}</TH>
              <TH>{t("type.label")}</TH>
              <TH>{t("risk.label")}</TH>
              <TH>{tc("status")}</TH>
              <TH>{t("plannedStart")}</TH>
              <TH>{tc("requester")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((c) => (
              <TR key={c.id}>
                <TD className="whitespace-nowrap tabular-nums">
                  <bdi>{c.ref}</bdi>
                </TD>
                <TD>
                  <Link href={`/itsm/changes/${c.id}`} className="text-accent hover:underline">
                    <bdi>{c.title}</bdi>
                  </Link>
                  {c.hasConflicts ? (
                    <span className="ms-2">
                      <Badge variant="warning">{t("conflicts.badge")}</Badge>
                    </span>
                  ) : null}
                </TD>
                <TD>
                  <Badge variant={c.type === "emergency" ? "destructive" : c.type === "standard" ? "muted" : "default"}>{t(`type.${c.type}`)}</Badge>
                </TD>
                <TD>
                  <Badge variant={RISK_VARIANT[c.riskLevel]}>{t(`risk.${c.riskLevel}`)}</Badge>
                </TD>
                <TD>
                  <Badge variant={CHANGE_STATUS_VARIANT[c.status]}>{t(`status.${c.status}`)}</Badge>
                </TD>
                <TD className="whitespace-nowrap text-sm">{when(c.plannedStart)}</TD>
                <TD className="text-sm">{c.requesterName ? <bdi>{c.requesterName}</bdi> : "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
