import { pickText } from "@murshid/shared";
import { Alert } from "@murshid/ui";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import type { PageContext } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";
import { currentTheme } from "@/lib/theme";
import { LocaleSwitcher } from "./locale-switcher";
import { Logo } from "./logo";
import { MobileNav } from "./mobile-nav";
import { MotionTabs, type TabLink } from "./motion-tabs";
import { ADMIN_NAV, MAIN_NAV, MOTION_TABS, type NavItem, visibleNav } from "./nav";
import { NavLink } from "./nav-link";
import { NotificationBell } from "./notification-bell";
import { TenantSwitcher } from "./tenant-switcher";
import { UserMenu } from "./user-menu";

export async function AppShell({ page, children }: { page: PageContext; children: ReactNode }) {
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");
  const td = await getTranslations("dashboard");
  const locale = await currentLocale();
  const theme = await currentTheme();
  const { ctx, session, tenants, platformAdmin } = page;
  const perms = new Set(ctx.subject.assignments.flatMap((a) => a.permissions));
  const main = visibleNav(MAIN_NAV, perms);
  const admin = visibleNav(ADMIN_NAV, perms);
  const soon = t("comingSoon");

  const platformItem: NavItem = { href: "/platform/tenants", labelKey: "tenants", icon: "tenants" };

  // The navigation, on navy: the classic sidebar and both looks' phone menu.
  const heading = "px-3.5 font-display text-xs font-medium text-navy-300";
  const navigation = (
      <nav aria-label={t("main")} className="flex flex-col gap-6">
        <ul className="flex flex-col gap-0.5">
          {main.map((item) => (
            <li key={item.href}>
              <NavLink item={item} label={t(item.labelKey)} soonLabel={soon} />
            </li>
          ))}
        </ul>
        {admin.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className={heading}>{t("admin")}</p>
            <ul className="flex flex-col gap-0.5">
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
            <p className={heading}>{t("platform")}</p>
            <NavLink item={platformItem} label={t("tenants")} soonLabel={soon} />
          </div>
        ) : null}
      </nav>
  );

  const link = (item: NavItem): TabLink => ({
    href: item.href,
    label: t(item.href === "/itsm" ? "itsmShort" : item.labelKey),
    icon: item.icon,
  });
  const tabs = MOTION_TABS.flatMap((href) => main.filter((i) => i.href === href && !i.soon)).map(link);
  const tabbed = new Set(tabs.map((x) => x.href));
  const more = [
    { items: main.filter((i) => !tabbed.has(i.href) && !i.soon).map(link) },
    { heading: t("admin"), items: admin.filter((i) => !i.soon).map(link) },
    ...(platformAdmin ? [{ heading: t("platform"), items: [link(platformItem)] }] : []),
  ];

  const tools = (
    <div className="ms-auto flex shrink-0 items-center gap-2">
      <LocaleSwitcher />
      <NotificationBell />
      <UserMenu
        name={session.user.name}
        email={session.user.email}
        theme={theme}
        labels={{
          account: t("account"),
          signOut: t("signOut"),
          security: t("security"),
          appearance: t("appearance"),
          classic: t("themeClassic"),
          motion: t("themeMotion"),
        }}
      />
    </div>
  );
  const tenantSwitcher = (
    <TenantSwitcher
      current={{ id: ctx.tenantId, name: pickText(ctx.tenant.name, locale) }}
      tenants={tenants.map((x) => ({
        id: x.tenantId,
        name: pickText(x.name, locale),
        isDemo: x.isDemo,
      }))}
      labels={{ switch: t("switchTenant"), current: t("currentTenant") }}
    />
  );
  const notices = ctx.breakGlassGrantId ? (
    <Alert tone="warning" className="mb-4">
      {td("breakGlass")}
    </Alert>
  ) : null;
  const top = (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-surface focus:px-3 focus:py-2"
      >
        {tc("skipToContent")}
      </a>
      {ctx.settings.isDemo ? (
        <div role="note" className="bg-warning-bg px-4 py-1.5 text-center text-xs font-medium text-warning">
          {tc("demoBanner")}
        </div>
      ) : null}
    </>
  );

  if (theme === "motion") {
    // Motion: the website's floating navy bar (logo, tabs, tools) over a centred page.
    return (
      <div className="flex min-h-dvh flex-col">
        {top}
        <header className="nav-dark sticky top-2.5 z-30 mx-3 mt-2.5 rounded-[2rem] bg-bar md:mx-8 md:mt-3.5 2xl:mx-auto 2xl:w-full 2xl:max-w-[92rem]">
          {/* One row on a phone (the menu panel opens below it); the tabs take a second row from md to 1400 px. */}
          <div className="flex h-16 items-center gap-x-3 gap-y-1 px-4 md:h-auto md:min-h-16 md:flex-wrap md:px-5 md:py-2">
            <MobileNav label={t("openMenu")} floating>
              {navigation}
            </MobileNav>
            <span className="shrink-0 md:hidden">
              <Logo compact onDark />
            </span>
            <span className="hidden shrink-0 md:inline">
              <Logo onDark />
            </span>
            {tenantSwitcher}
            <div className="order-last hidden w-full justify-center md:flex min-[1400px]:order-none min-[1400px]:w-auto min-[1400px]:flex-1">
              <MotionTabs label={t("main")} moreLabel={t("more")} tabs={tabs} more={more} />
            </div>
            {tools}
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[90rem] flex-1 px-4 py-8 md:px-8">
          {notices}
          {children}
        </main>
      </div>
    );
  }

  // Classic: a navy sidebar, a slim header and the page on cream.
  return (
    <div className="flex min-h-dvh flex-col">
      {top}
      <div className="flex flex-1">
        <aside className="nav-dark hidden w-68 shrink-0 flex-col gap-6 self-start bg-brand-navy px-4 py-5 [scrollbar-color:rgb(255_255_255/0.25)_transparent] md:sticky md:top-0 md:flex md:h-dvh md:overflow-y-auto">
          <div className="px-2">
            <Logo onDark />
          </div>
          {navigation}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background px-4 md:bg-background/85 md:px-8 md:backdrop-blur-md">
            <MobileNav label={t("openMenu")}>
              {navigation}
            </MobileNav>
            <span className="shrink-0 md:hidden">
              <Logo compact />
            </span>
            {tenantSwitcher}
            {tools}
          </header>
          <main id="main" className="flex-1 px-4 py-6 md:px-8 md:py-8">
            {notices}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
