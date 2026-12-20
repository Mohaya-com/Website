import { hasPermission } from "@murshid/core";
import { itsmOptions, listProblems } from "@murshid/core/itsm";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Bug } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { createProblemAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { PRIORITY_VARIANT, PROBLEM_STATUS_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { FilterChips, Panel, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.problem"))("list.title") };
}

export default async function ProblemsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const { ctx } = await requirePage("itsm.problem:read", { tenantWide: true });
  const sp = await searchParams;
  const view = sp.view === "all" ? "all" : "open";
  const t = await getTranslations("itsm.problem");
  const tc = await getTranslations("itsm.common");
  const tp = await getTranslations("itsm.priority");
  const canManage = hasPermission(ctx, "itsm.problem:manage");
  const [rows, options] = await Promise.all([listProblems(ctx, { status: view, q: sp.q }), canManage ? itsmOptions(ctx) : null]);
  const o = options ? formOptions(options, await currentLocale()) : null;
  return (
    <>
      <PageHeader title={t("list.title")} description={t("list.subtitle")} />
      {o ? (
        <div className="mb-6">
          <Panel title={t("list.new")}>
            <ActionForm
              action={createProblemAction}
              submitLabel={t("form.submit")}
              variant="accent"
              columns={2}
              fields={[
                { name: "title", label: tc("title"), type: "text", required: true, minLength: 3, maxLength: 300, wide: true },
                { name: "description", label: tc("description"), type: "textarea" },
                { name: "priority", label: tc("priority"), type: "select", options: enumOptions([1, 2, 3, 4], (k) => tp(k)), defaultValue: "3" },
                { name: "serviceId", label: tc("service"), type: "select", emptyOption: tc("noneOption"), options: o.services },
                { name: "groupId", label: tc("group"), type: "select", emptyOption: tc("noneOption"), options: o.groups },
                { name: "assigneeId", label: tc("assignee"), type: "select", emptyOption: tc("unassigned"), options: o.people, filterBy: { field: "groupId", map: o.members } },
              ]}
            />
          </Panel>
        </div>
      ) : null}
      <FilterChips
        label={t("list.filterLabel")}
        items={(["open", "all"] as const).map((v) => ({ href: `/itsm/problems${qs({ view: v === "open" ? undefined : v, q: sp.q })}`, label: t(`list.view.${v}`), current: v === view }))}
      />
      <SearchForm action="/itsm/problems" q={sp.q} keep={{ view: view === "all" ? "all" : undefined }} />
      {rows.length === 0 ? (
        <EmptyState icon={<Bug />} title={t("list.empty")} />
      ) : (
        <Table scrollLabel={t("list.title")}>
          <THead>
            <tr>
              <TH>{tc("ref")}</TH>
              <TH>{tc("title")}</TH>
              <TH>{tc("priority")}</TH>
              <TH>{tc("status")}</TH>
              <TH>{t("incidents")}</TH>
              <TH>{tc("assignee")}</TH>
              <TH>{t("age")}</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((p) => (
              <TR key={p.id}>
                <TD className="whitespace-nowrap tabular-nums">
                  <bdi>{p.ref}</bdi>
                </TD>
                <TD>
                  <Link href={`/itsm/problems/${p.id}`} className="text-accent hover:underline">
                    <bdi>{p.title}</bdi>
                  </Link>
                </TD>
                <TD>
                  <Badge variant={PRIORITY_VARIANT[p.priority]}>{tp(String(p.priority))}</Badge>
                </TD>
                <TD>
                  <Badge variant={PROBLEM_STATUS_VARIANT[p.status]}>{t(`status.${p.status}`)}</Badge>
                </TD>
                <TD className="tabular-nums">{p.incidents}</TD>
                <TD className="text-sm">{p.assigneeName ? <bdi>{p.assigneeName}</bdi> : tc("unassigned")}</TD>
                <TD className="text-sm tabular-nums">{t("days", { days: p.ageDays })}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </>
  );
}
