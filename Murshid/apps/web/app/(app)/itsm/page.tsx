import { hasPermission } from "@murshid/core";
import { itsmOverview } from "@murshid/core/itsm";
import { Card, CardContent, CardHeader, CardTitle, PageHeader, Stat } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { pageContext } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("itsm.overview"))("title") };
}

function Tile({ title, href, link, children }: { title: string; href: string; link: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">{title}</CardTitle>
        <Link href={href} className="text-sm text-accent hover:underline">
          {link}
        </Link>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3">{children}</CardContent>
    </Card>
  );
}

export default async function ItsmOverviewPage() {
  const { ctx } = await pageContext();
  const staff = ["itsm.incident:read", "itsm.change:read", "itsm.request:manage", "itsm.cmdb:read", "kpi:read"].some((p) => hasPermission(ctx, p as never));
  if (!staff) redirect("/itsm/portal");
  const t = await getTranslations("itsm.overview");
  const o = await itsmOverview(ctx);
  const open = t("open");
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <div className="mb-6 grid grid-cols-2 gap-4 rounded-lg border border-border bg-surface p-4 sm:grid-cols-4">
        <Stat label={t("mine.incidents")} value={o.mine.incidents} />
        <Stat label={t("mine.requests")} value={o.mine.requests} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {o.incidents ? (
          <Tile title={t("incidents.title")} href="/itsm/incidents" link={open}>
            <Stat label={t("incidents.open")} value={o.incidents.open} />
            <Stat label={t("incidents.major")} value={o.incidents.major} />
            <Stat label={t("incidents.unassigned")} value={o.incidents.unassigned} />
            <Stat label={t("incidents.p1")} value={o.incidents.byPriority.P1 ?? 0} />
            <Stat label={t("incidents.atRisk")} value={o.incidents.atRisk} />
            <Stat label={t("incidents.breached")} value={o.incidents.breached} />
          </Tile>
        ) : null}
        {o.changes ? (
          <Tile title={t("changes.title")} href="/itsm/changes" link={open}>
            <Stat label={t("changes.open")} value={o.changes.open} />
            <Stat label={t("changes.awaitingCab")} value={o.changes.awaitingCab} />
            <Stat label={t("changes.next7Days")} value={o.changes.next7Days} />
            <Stat label={t("changes.emergency")} value={o.changes.emergencyThisMonth} />
          </Tile>
        ) : null}
        {o.problems ? (
          <Tile title={t("problems.title")} href="/itsm/problems" link={open}>
            <Stat label={t("problems.open")} value={o.problems.open} />
            <Stat label={t("problems.knownErrors")} value={o.problems.knownErrors} />
          </Tile>
        ) : null}
        {o.requests ? (
          <Tile title={t("requests.title")} href="/itsm/requests" link={open}>
            <Stat label={t("requests.open")} value={o.requests.open} />
            <Stat label={t("requests.pendingApproval")} value={o.requests.pendingApproval} />
            <Stat label={t("requests.breached")} value={o.requests.breached} />
          </Tile>
        ) : null}
        {o.patches ? (
          <Tile title={t("patches.title")} href="/itsm/patches" link={open}>
            <Stat label={t("patches.open")} value={o.patches.open} />
            <Stat label={t("patches.overdue")} value={o.patches.overdue} />
            <Stat label={t("patches.exceptionsPending")} value={o.patches.exceptionsPending} />
          </Tile>
        ) : null}
        {o.cmdb ? (
          <Tile title={t("cmdb.title")} href="/itsm/cmdb" link={open}>
            <Stat label={t("cmdb.total")} value={o.cmdb.total} />
            <Stat label={t("cmdb.noOwner")} value={o.cmdb.noOwner} />
          </Tile>
        ) : null}
      </div>
    </>
  );
}
