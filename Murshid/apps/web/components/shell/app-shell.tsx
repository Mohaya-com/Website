import { pickText } from "@murshid/shared";
import { Alert } from "@murshid/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import type { PageContext } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";
import { LocaleSwitcher } from "./locale-switcher";
import { Logo } from "./logo";
import { MobileNav } from "./mobile-nav";
import { ADMIN_NAV, MAIN_NAV, type NavItem } from "./nav";
import { NavLink } from "./nav-link";
import { NotificationBell } from "./notification-bell";
import { TenantSwitcher } from "./tenant-switcher";
import { UserMenu } from "./user-menu";

function visible(items: NavItem[], perms: Set<string>) {
  return items.filter((i) => !i.permission || perms.has(i.permission));
}

export async function AppShell({ page, children }: { page: PageContext; children: ReactNode }) {
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");
  const td = await getTranslations("dashboard");
  const locale = await currentLocale();
  const { ctx, session, tenants, platformAdmin } = page;
  const perms = new Set(ctx.subject.assignments.flatMap((a) => a.permissions));
  const main = visible(MAIN_NAV, perms);
  const admin = visible(ADMIN_NAV, perms);
  const soon = t("comingSoon");

  const sidebar = (
    <nav aria-label={t("main")} className="flex flex-col gap-6">
      <ul className="flex flex-col gap-1">
        {main.map((item) => (
          <li key={item.href}>
            <NavLink item={item} label={t(item.labelKey)} soonLabel={soon} />
          </li>
        ))}
      </ul>
      {admin.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="px-3 text-xs font-semibold uppercase tracking-wide text-navy-300">{t("admin")}</p>
          <ul className="flex flex-col gap-1">
            {admin.map((item) => (
              <li key={item.href}>
                <NavLink item={item} label={t(item.labelKey)} soonLabel={soon} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {platformAdmin ? (
        <div className="flex flex-col gap-1">
          <p className="px-3 text-xs font-semibold uppercase tracking-wide text-navy-300">{t("platform")}</p>
          <NavLink
            item={{ href: "/platform/tenants", labelKey: "tenants", icon: "tenants" }}
            label={t("tenants")}
            soonLabel={soon}
          />
        </div>
      ) : null}
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        {tc("skipToContent")}
      </a>
      {ctx.settings.isDemo ? (
        <div role="note" className="bg-warning-bg px-4 py-1.5 text-center text-xs font-medium text-warning">
          {tc("demoBanner")}
        </div>
      ) : null}
      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 flex-col gap-6 bg-navy-900 px-3 py-4 md:flex">
          <div className="px-3 text-white [&_span]:text-white">
            <Logo />
          </div>
          {sidebar}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-4">
            <MobileNav label={t("openMenu")}>{sidebar}</MobileNav>
            <TenantSwitcher
              current={{ id: ctx.tenantId, name: pickText(ctx.tenant.name, locale) }}
              tenants={tenants.map((x) => ({
                id: x.tenantId,
                name: pickText(x.name, locale),
                isDemo: x.isDemo,
              }))}
              labels={{ switch: t("switchTenant"), current: t("currentTenant") }}
            />
            <div className="ms-auto flex items-center gap-2">
              <LocaleSwitcher />
              <NotificationBell labels={{ title: t("notifications"), empty: t("noNotifications") }} />
              <UserMenu
                name={session.user.name}
                email={session.user.email}
                labels={{ account: t("account"), signOut: t("signOut"), security: t("security") }}
              />
            </div>
          </header>
          <main id="main" className="flex-1 px-4 py-6 md:px-8">
            {ctx.breakGlassGrantId ? (
              <Alert tone="warning" className="mb-4">
                {td("breakGlass")}
              </Alert>
            ) : null}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
