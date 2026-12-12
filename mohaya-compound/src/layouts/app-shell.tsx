import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Bell, Building2, ClipboardCheck, DoorOpen, FileBarChart, Hammer, House, LayoutDashboard, LogOut, Menu,
  Package, QrCode, ScrollText, Settings, ShieldAlert, ShieldCheck, UserRound, Users, Wrench, X, type LucideIcon,
} from "lucide-react";
import { Brand, LogoMark } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/language-switch";
import { EnableBiometricPrompt } from "@/features/passkey/ui";
import { cn } from "@/lib/utils";
import { InstallPrompt } from "@/components/pwa-prompts";
import { useSession } from "@/features/auth/session";
import { useNotifications } from "@/features/notifications/provider";
import type { LoginRole } from "@/features/auth/schemas";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  group?: string;
}

export function useNavItems(role: LoginRole): NavItem[] {
  const { t } = useTranslation();
  if (role === "RESIDENT") {
    return [
      { to: "/resident", label: t("app.nav.home"), icon: House, end: true },
      { to: "/resident/visitors", label: t("app.nav.visitors"), icon: QrCode },
      { to: "/resident/deliveries", label: t("app.nav.deliveries"), icon: Package },
      { to: "/resident/requests", label: t("app.nav.requests"), icon: Wrench },
      { to: "/resident/profile", label: t("app.nav.profile"), icon: UserRound },
    ];
  }
  if (role === "SECURITY_GUARD") {
    return [
      { to: "/guard", label: t("app.nav.home"), icon: House, end: true },
      { to: "/guard/delivery", label: t("app.nav.deliveryEntry"), icon: Package },
      { to: "/guard/visitor", label: t("app.nav.visitorEntry"), icon: QrCode },
      { to: "/guard/checkout", label: t("app.nav.checkout"), icon: DoorOpen },
      { to: "/guard/inside", label: t("app.nav.inside"), icon: Users },
    ];
  }
  const ops = t("app.nav.groupOps");
  const people = t("app.nav.groupPeople");
  const system = t("app.nav.groupSystem");
  return [
    { to: "/admin", label: t("app.nav.dashboard"), icon: LayoutDashboard, end: true, group: ops },
    { to: "/admin/deliveries", label: t("app.nav.deliveriesAdmin"), icon: Package, group: ops },
    { to: "/admin/visitors", label: t("app.nav.visitorsAdmin"), icon: QrCode, group: ops },
    { to: "/admin/maintenance", label: t("app.nav.maintenance"), icon: Wrench, group: ops },
    { to: "/admin/alerts", label: t("app.nav.alerts"), icon: ShieldAlert, group: ops },
    { to: "/admin/registrations", label: t("app.nav.approvals"), icon: ClipboardCheck, group: people },
    { to: "/admin/villas", label: t("app.nav.villas"), icon: Building2, group: people },
    { to: "/admin/residents", label: t("app.nav.residents"), icon: Users, group: people },
    { to: "/admin/guards", label: t("app.nav.guards"), icon: ShieldCheck, group: people },
    { to: "/admin/technicians", label: t("app.nav.technicians"), icon: Hammer, group: people },
    { to: "/admin/reports", label: t("app.nav.reports"), icon: FileBarChart, group: system },
    { to: "/admin/notifications", label: t("app.notifications"), icon: Bell, group: system },
    { to: "/admin/audit", label: t("app.nav.audit"), icon: ScrollText, group: system },
    { to: "/admin/settings", label: t("app.nav.settings"), icon: Settings, group: system },
  ];
}

function SidebarLinks({ items, compact, onNavigate }: { items: NavItem[]; compact?: boolean; onNavigate?: () => void }) {
  let lastGroup: string | undefined;
  return (
    <ul className="grid gap-1">
      {items.map((item) => {
        const heading = item.group && item.group !== lastGroup && !compact ? item.group : null;
        lastGroup = item.group;
        return (
          <li key={item.to}>
            {heading ? <p className="mt-4 mb-1 px-3 text-[11px] font-bold tracking-wide text-muted">{heading}</p> : null}
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              title={compact ? item.label : undefined}
              className={({ isActive }) =>
                cn(
                  "flex min-h-11 items-center gap-3 rounded-sm px-3 text-sm transition-colors",
                  compact && "flex-col justify-center gap-1 px-1 py-2 text-center text-[11px] leading-tight",
                  isActive ? "bg-primary font-bold text-white" : "text-ink hover:bg-mist",
                )
              }
            >
              <item.icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
              <span>{item.label}</span>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

/** True while a text field has focus, i.e. the on-screen keyboard is likely open. */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" ||
        (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit", "file", "range"].includes((el as HTMLInputElement).type)));
    const onIn = (e: FocusEvent) => { if (isField(e.target)) setTyping(true); };
    const onOut = () => setTimeout(() => setTyping(isField(document.activeElement)), 50);
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); };
  }, []);
  return typing;
}

function BottomNav({ items }: { items: NavItem[] }) {
  const { t } = useTranslation();
  // iOS moves fixed bars above the keyboard, where they cover the form; hide the bar while typing.
  const typing = useTyping();
  return (
    <nav aria-label={t("home.nav.main")} className={cn("pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ivory md:hidden", typing && "hidden")}>
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn("flex min-h-16 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-tight", isActive ? "font-bold text-primary" : "text-muted")
              }
            >
              {({ isActive }) => (
                <>
                  <span className={cn("grid h-7 w-12 place-items-center rounded-full", isActive && "bg-sage")}>
                    <item.icon aria-hidden="true" className="size-5" strokeWidth={isActive ? 2.2 : 1.75} />
                  </span>
                  <span className="max-w-full truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function UserBlock() {
  const { t } = useTranslation();
  const { state, membership, signOut } = useSession();
  if (state.status !== "signed-in") return null;
  return (
    <div className="flex items-center gap-2">
      <div className="hidden text-end leading-tight sm:block">
        <strong className="block text-sm">{state.context.profile.full_name}</strong>
        <small className="block text-xs text-muted">
          {membership?.villa_number ? t("resident.villaLabel", { villa: membership.villa_number }) : membership ? t(`roles.${membership.role}`) : null}
        </small>
      </div>
      <button
        type="button"
        onClick={() => void signOut()}
        className="grid size-11 place-items-center rounded-full border border-line text-ink hover:bg-mist"
        aria-label={t("common.logout")}
        title={t("common.logout")}
      >
        <LogOut aria-hidden="true" className="size-5 rtl:-scale-x-100" />
      </button>
    </div>
  );
}

function NotificationBell({ count, to }: { count: number; to: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to={to}
      className="relative grid size-11 place-items-center rounded-full border border-line hover:bg-mist"
      aria-label={count > 0 ? `${t("app.notifications")} — ${t("app.unread", { count })}` : t("app.notifications")}
    >
      <Bell aria-hidden="true" className="size-5" />
      {count > 0 ? (
        <span aria-hidden="true" className="num absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-error px-1 text-[11px] font-bold text-white">
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * Role shell.
 * - < 768px: top bar + bottom navigation (resident, guard) or a drawer (admin, many modules).
 * - 768–1279px: compact icon rail (adaptive sidebar).
 * - ≥ 1280px: full sidebar + top bar.
 */
export function AppShell({ role, title, unread = 0, children }: { role: LoginRole; title: string; unread?: number; children: ReactNode }) {
  const { t } = useTranslation();
  const items = useNavItems(role);
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  const usesDrawer = role === "ADMIN";
  const { unread: liveUnread } = useNotifications();
  const notificationsPath = role === "RESIDENT" ? "/resident/notifications" : role === "SECURITY_GUARD" ? "/guard/notifications" : "/admin/notifications";

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[96px_minmax(0,1fr)] xl:grid-cols-[264px_minmax(0,1fr)]">
      <a href="#main" className="absolute -top-24 z-50 bg-ivory p-3 focus:top-0">{t("common.skipToContent")}</a>

      {/* Sidebar / rail */}
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-e border-line bg-ivory md:flex">
        <Link to={items[0]!.to} className="flex min-h-20 items-center justify-center px-3 xl:justify-start xl:px-5">
          <span className="xl:hidden"><LogoMark /><span className="sr-only">{t("brand.full")}</span></span>
          <span className="hidden xl:block"><Brand /></span>
        </Link>
        <nav aria-label={t("home.nav.main")} className="flex-1 px-2 pb-6 xl:px-4">
          <div className="xl:hidden"><SidebarLinks items={items} compact /></div>
          <div className="hidden xl:block"><SidebarLinks items={items} /></div>
        </nav>
      </aside>

      <div className={cn("flex min-h-dvh min-w-0 flex-col", !usesDrawer && "pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0")}>
        <header className="pt-safe sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 sm:px-6 xl:min-h-20 xl:px-10">
            <div className="flex min-w-0 items-center gap-2">
              {usesDrawer ? (
                <button type="button" onClick={() => setDrawer(true)} aria-label={t("app.menu")} aria-expanded={drawer}
                  className="grid size-11 shrink-0 place-items-center rounded-full border border-line md:hidden">
                  <Menu aria-hidden="true" className="size-5" />
                </button>
              ) : null}
              <Link to={items[0]!.to} aria-label={t("brand.full")}
                className={cn("size-11 shrink-0 place-items-center md:hidden", usesDrawer ? "hidden min-[400px]:grid" : "grid")}><LogoMark className="size-10" /></Link>
              <h1 className="truncate text-lg font-bold xl:text-xl">{title}</h1>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell count={liveUnread || unread} to={notificationsPath} />
              <LanguageSwitch />
              <UserBlock />
            </div>
          </div>
        </header>

        <main id="main" className="flex-1 px-4 py-5 sm:px-6 sm:py-6 xl:px-10 xl:py-8">{children}</main>
        <EnableBiometricPrompt />
      </div>

      {!usesDrawer ? <BottomNav items={items} /> : null}
      <InstallPrompt />

      {usesDrawer && drawer ? (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label={t("app.menu")}>
          <button type="button" className="absolute inset-0 bg-forest/60" aria-label={t("app.closeMenu")} onClick={() => setDrawer(false)} />
          <div className="pt-safe pb-safe absolute inset-y-0 start-0 flex w-[min(320px,85vw)] flex-col overflow-y-auto bg-ivory">
            <div className="flex min-h-16 items-center justify-between px-4">
              <Brand />
              <button type="button" onClick={() => setDrawer(false)} aria-label={t("app.closeMenu")} className="grid size-11 place-items-center rounded-full border border-line">
                <X aria-hidden="true" className="size-5" />
              </button>
            </div>
            <nav aria-label={t("home.nav.main")} className="px-3 pb-6"><SidebarLinks items={items} onNavigate={() => setDrawer(false)} /></nav>
          </div>
        </div>
      ) : null}
    </div>
  );
}


