import { hasPermission } from "@murshid/core";
import { listRequests } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { REQUEST_STATUS_VARIANT } from "@/components/itsm/labels";
import { FilterChips, Pager, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.request"))("list.title") };
}

const VIEWS = ["open", "mine", "all"] as const;
type View = (typeof VIEWS)[number];
const PAGE_SIZE = 25;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; page?: string }> }) {
  const { ctx } = await requirePage("itsm.request:manage", { tenantWide: true });
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "open";
  const page = Math.max(1, Number(sp.page) || 1);
  const t = await getTranslations("itsm.request");
  const tc = await getTranslations("itsm.common");
  const ts = await getTranslations("itsm.sla");
  const format = await getFormatter();
  const text = await textPicker();
  const { items, total } = await listRequests(ctx, {
    q: sp.q,
    page,
    pageSize: PAGE_SIZE,
    ...(view === "open" ? { status: "open" as const } : view === "mine" ? { assigneeId: ctx.membershipId ?? undefined, status: "open" as const } : {}),
  });
  const href = (p: number) => `/itsm/requests${qs({ view: view === "open" ? undefined : view, q: sp.q, page: p > 1 ? p : undefined })}`;
  return (
    <>
      <PageHeader title={t("list.title")} description={t("list.subtitle")} />
      <FilterChips
        label={t("list.filterLabel")}
        items={VIEWS.map((v) => ({ href: `/itsm/requests${qs({ view: v === "open" ? undefined : v, q: sp.q })}`, label: t(`list.view.${v}`), current: v === view }))}
      />
      <SearchForm action="/itsm/requests" q={sp.q} keep={{ view: view === "open" ? undefined : view }} />
      {items.length === 0 ? (
        <EmptyState icon={<Inbox />} title={t("list.empty")} />
      ) : (
        <>
          <Table scrollLabel={t("list.title")}>
            <THead>
              <tr>
                <TH>{tc("ref")}</TH>
                <TH>{t("item")}</TH>
                <TH>{tc("status")}</TH>
                <TH>{tc("requester")}</TH>
                <TH>{tc("group")}</TH>
                <TH>{tc("assignee")}</TH>
                <TH>{tc("opened")}</TH>
                <TH>{tc("sla")}</TH>
              </tr>
            </THead>
            <TBody>
              {items.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap">
                    <Link href={`/itsm/requests/${r.id}`} className="text-accent hover:underline">
                      <bdi className="tabular-nums">{r.ref}</bdi>
                    </Link>
                  </TD>
                  <TD>{text(r.itemName)}</TD>
                  <TD>
                    <Badge variant={REQUEST_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>
                  </TD>
                  <TD className="text-sm">{r.requesterName ? <bdi>{r.requesterName}</bdi> : "—"}</TD>
                  <TD className="text-sm">{r.groupName ? text(r.groupName) : "—"}</TD>
                  <TD className="text-sm">{r.assigneeName ? <bdi>{r.assigneeName}</bdi> : tc("unassigned")}</TD>
                  <TD className="whitespace-nowrap text-sm">{format.dateTime(new Date(r.createdAt), { dateStyle: "medium" })}</TD>
                  <TD>
                    {r.slaBreached ? <Badge variant="destructive">{ts("state.breached")}</Badge> : r.slaAtRisk ? <Badge variant="warning">{ts("state.atRisk")}</Badge> : "—"}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pager page={page} pageSize={PAGE_SIZE} total={total} href={href} />
        </>
      )}
      {hasPermission(ctx, "itsm.catalog:manage") ? (
        <p className="mt-4 text-sm">
          <Link href="/itsm/catalog" className="text-accent hover:underline">
            {t("list.catalogLink")}
          </Link>
        </p>
      ) : null}
    </>
  );
}
