import { hasPermission } from "@murshid/core";
import { itsmOptions, listIncidents } from "@murshid/core/itsm";
import { INCIDENT_CATEGORIES, INCIDENT_CHANNELS } from "@murshid/shared";
import { Badge, EmptyState, PageHeader, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import { Siren } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { createIncidentAction } from "@/app/(app)/itsm/actions";
import { ActionForm } from "@/components/itsm/action-form";
import { INCIDENT_STATUS_VARIANT, PRIORITY_VARIANT } from "@/components/itsm/labels";
import { enumOptions, formOptions } from "@/components/itsm/options";
import { FilterChips, Pager, Panel, qs } from "@/components/itsm/parts";
import { SearchForm } from "@/components/itsm/search-form";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.incident"))("list.title") };
}

const VIEWS = ["open", "mine", "major", "all"] as const;
type View = (typeof VIEWS)[number];
const PAGE_SIZE = 25;

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; page?: string }> }) {
  const { ctx } = await requirePage("itsm.incident:read", { tenantWide: true });
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : "open";
  const page = Math.max(1, Number(sp.page) || 1);
  const t = await getTranslations("itsm.incident");
  const tc = await getTranslations("itsm.common");
  const tp = await getTranslations("itsm.priority");
  const tl = await getTranslations("itsm.level");
  const ts = await getTranslations("itsm.sla.state");
  const format = await getFormatter();
  const text = await textPicker();
  const canManage = hasPermission(ctx, "itsm.incident:manage");
  const [{ items, total }, options] = await Promise.all([
    listIncidents(ctx, { status: view === "all" ? "all" : "open", mine: view === "mine", major: view === "major", q: sp.q, page, pageSize: PAGE_SIZE }),
    canManage ? itsmOptions(ctx) : null,
  ]);
  const o = options ? formOptions(options, await currentLocale()) : null;

  return (
    <>
      <PageHeader title={t("list.title")} description={t("list.subtitle")} />
      {o ? (
        <div className="mb-6">
          <Panel title={t("list.new")}>
            <ActionForm
              action={createIncidentAction}
              submitLabel={t("form.submit")}
              variant="accent"
              columns={2}
              fields={[
                { name: "title", label: t("form.title"), type: "text", required: true, minLength: 3, maxLength: 300, wide: true },
                { name: "description", label: t("form.description"), type: "textarea", maxLength: 8000 },
                { name: "category", label: t("form.category"), type: "select", options: enumOptions(INCIDENT_CATEGORIES, (k) => t(`category.${k}`)) },
                { name: "channel", label: t("form.channel"), type: "select", options: enumOptions(INCIDENT_CHANNELS, (k) => t(`channel.${k}`)), defaultValue: "phone" },
                { name: "impact", label: t("form.impact"), type: "select", options: enumOptions([1, 2, 3], (k) => tl(k)), defaultValue: "3", hint: t("form.impactHint") },
                { name: "urgency", label: t("form.urgency"), type: "select", options: enumOptions([1, 2, 3], (k) => tl(k)), defaultValue: "3", hint: t("form.urgencyHint") },
                { name: "callerId", label: t("form.caller"), type: "select", emptyOption: tc("noneOption"), options: o.people },
                { name: "serviceId", label: t("form.service"), type: "select", emptyOption: tc("noneOption"), options: o.services },
                { name: "groupId", label: t("form.group"), type: "select", emptyOption: tc("noneOption"), options: o.groups },
                { name: "assigneeId", label: t("form.assignee"), type: "select", emptyOption: tc("unassigned"), options: o.people, filterBy: { field: "groupId", map: o.members } },
              ]}
            />
          </Panel>
        </div>
      ) : null}
      <FilterChips
        label={t("list.filterLabel")}
        items={VIEWS.map((v) => ({ href: `/itsm/incidents${qs({ view: v === "open" ? undefined : v, q: sp.q })}`, label: t(`list.view.${v}`), current: v === view }))}
      />
      <SearchForm action="/itsm/incidents" q={sp.q} keep={{ view: view === "open" ? undefined : view }} />
      <p className="mb-2 text-sm text-muted-foreground">{tc("total", { count: total })}</p>
      {items.length === 0 ? (
        <EmptyState icon={<Siren />} title={t("list.empty")} />
      ) : (
        <Table scrollLabel={t("list.title")}>
          <THead>
            <tr>
              <TH>{tc("ref")}</TH>
              <TH>{tc("title")}</TH>
              <TH>{tc("priority")}</TH>
              <TH>{tc("status")}</TH>
              <TH>{tc("assignee")}</TH>
              <TH>{tc("opened")}</TH>
              <TH>{tc("sla")}</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((i) => (
              <TR key={i.id}>
                <TD className="whitespace-nowrap tabular-nums">
                  <bdi>{i.ref}</bdi>
                </TD>
                <TD>
                  <Link href={`/itsm/incidents/${i.id}`} className="text-accent hover:underline">
                    <bdi>{i.title}</bdi>
                  </Link>
                  {i.major ? (
                    <span className="ms-2">
                      <Badge variant="destructive">{t("major.badge")}</Badge>
                    </span>
                  ) : null}
                </TD>
                <TD>
                  <Badge variant={PRIORITY_VARIANT[i.priority]}>{tp(String(i.priority))}</Badge>
                </TD>
                <TD>
                  <Badge variant={INCIDENT_STATUS_VARIANT[i.status]}>{t(`status.${i.status}`)}</Badge>
                </TD>
                <TD className="text-sm">
                  {i.assigneeName ? <bdi>{i.assigneeName}</bdi> : i.groupName ? text(i.groupName) : <span className="text-muted-foreground">{tc("unassigned")}</span>}
                </TD>
                <TD className="whitespace-nowrap text-sm">{format.dateTime(new Date(i.openedAt), { dateStyle: "medium", timeStyle: "short" })}</TD>
                <TD>
                  {i.sla ? (
                    <Badge variant={i.sla.breached ? "destructive" : i.sla.atRisk ? "warning" : i.sla.paused ? "outline" : "muted"}>
                      {ts(i.sla.breached ? "breached" : i.sla.atRisk ? "atRisk" : i.sla.paused ? "paused" : "running")}
                    </Badge>
                  ) : (
                    "—"
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pager page={page} pageSize={PAGE_SIZE} total={total} href={(p) => `/itsm/incidents${qs({ view: view === "open" ? undefined : view, q: sp.q, page: p })}`} />
    </>
  );
}
