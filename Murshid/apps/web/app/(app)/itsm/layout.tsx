import { hasPermission } from "@murshid/core";
import { canUseItsm } from "@murshid/core/itsm";
import type { Permission } from "@murshid/shared";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ItsmTabs } from "@/components/itsm/tabs";
import { pageContext } from "@/lib/context";

type Tab = { href: string; key: string; permission?: Permission };

/** The section's pages in four groups; a group none of whose pages the user may open is left out. */
const GROUPS: Array<{ key: string; tabs: Tab[] }> = [
  {
    key: "operations",
    tabs: [
      { href: "/itsm", key: "overview" },
      { href: "/itsm/portal", key: "portal", permission: "itsm.request:submit" },
      { href: "/itsm/incidents", key: "incidents", permission: "itsm.incident:read" },
      { href: "/itsm/problems", key: "problems", permission: "itsm.problem:read" },
    ],
  },
  {
    key: "change",
    tabs: [
      { href: "/itsm/changes", key: "changes", permission: "itsm.change:read" },
      { href: "/itsm/cab", key: "cab", permission: "itsm.change:read" },
      { href: "/itsm/calendar", key: "calendar", permission: "itsm.change:read" },
      { href: "/itsm/releases", key: "releases", permission: "itsm.change:read" },
      { href: "/itsm/patches", key: "patches", permission: "itsm.change:read" },
    ],
  },
  {
    key: "service",
    tabs: [
      { href: "/itsm/requests", key: "requests", permission: "itsm.request:manage" },
      { href: "/itsm/catalog", key: "catalog", permission: "itsm.request:submit" },
      { href: "/itsm/cmdb", key: "cmdb", permission: "itsm.cmdb:read" },
      { href: "/itsm/kb", key: "kb", permission: "itsm.kb:read" },
    ],
  },
  {
    key: "measure",
    tabs: [
      { href: "/itsm/sla", key: "sla", permission: "kpi:read" },
      { href: "/itsm/kpis", key: "kpis", permission: "kpi:read" },
    ],
  },
];

export default async function ItsmLayout({ children }: { children: ReactNode }) {
  const { ctx } = await pageContext();
  if (!canUseItsm(ctx)) redirect("/forbidden");
  const t = await getTranslations("itsm.tabs");
  const groups = GROUPS.map((group) => ({
    key: group.key,
    heading: t(`groups.${group.key}`),
    items: group.tabs
      .filter((tab) => !tab.permission || hasPermission(ctx, tab.permission))
      .map((tab) => ({ href: tab.href, label: t(tab.key) })),
  })).filter((group) => group.items.length > 0);
  return (
    <>
      <ItsmTabs label={t("label")} groups={groups} />
      {children}
    </>
  );
}
