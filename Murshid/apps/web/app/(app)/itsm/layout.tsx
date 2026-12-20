import { hasPermission } from "@murshid/core";
import { canUseItsm } from "@murshid/core/itsm";
import type { Permission } from "@murshid/shared";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { ItsmTabs } from "@/components/itsm/tabs";
import { pageContext } from "@/lib/context";

const TABS: Array<{ href: string; key: string; permission?: Permission }> = [
  { href: "/itsm", key: "overview" },
  { href: "/itsm/portal", key: "portal", permission: "itsm.request:submit" },
  { href: "/itsm/incidents", key: "incidents", permission: "itsm.incident:read" },
  { href: "/itsm/problems", key: "problems", permission: "itsm.problem:read" },
  { href: "/itsm/changes", key: "changes", permission: "itsm.change:read" },
  { href: "/itsm/cab", key: "cab", permission: "itsm.change:read" },
  { href: "/itsm/calendar", key: "calendar", permission: "itsm.change:read" },
  { href: "/itsm/releases", key: "releases", permission: "itsm.change:read" },
  { href: "/itsm/patches", key: "patches", permission: "itsm.change:read" },
  { href: "/itsm/requests", key: "requests", permission: "itsm.request:manage" },
  { href: "/itsm/catalog", key: "catalog", permission: "itsm.request:submit" },
  { href: "/itsm/cmdb", key: "cmdb", permission: "itsm.cmdb:read" },
  { href: "/itsm/kb", key: "kb", permission: "itsm.kb:read" },
  { href: "/itsm/sla", key: "sla", permission: "kpi:read" },
  { href: "/itsm/kpis", key: "kpis", permission: "kpi:read" },
];

export default async function ItsmLayout({ children }: { children: ReactNode }) {
  const { ctx } = await pageContext();
  if (!canUseItsm(ctx)) redirect("/forbidden");
  const t = await getTranslations("itsm.tabs");
  const items = TABS.filter((tab) => !tab.permission || hasPermission(ctx, tab.permission)).map((tab) => ({ href: tab.href, label: t(tab.key) }));
  return (
    <>
      <ItsmTabs label={t("label")} items={items} />
      {children}
    </>
  );
}
