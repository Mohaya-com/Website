import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Brand } from "@/components/brand/logo";
import { LanguageSwitch } from "@/components/language-switch";
import { Button } from "@/components/ui/button";

export const container = "mx-auto w-[min(1240px,calc(100%-40px))] max-[400px]:w-[calc(100%-28px)] md:w-[min(1240px,calc(100%-80px))]";

export function PublicHeader({ showNav = false }: { showNav?: boolean }) {
  const { t } = useTranslation();
  return (
    <header className="pt-safe sticky top-0 z-20 border-b border-line bg-paper">
      <div className={`${container} flex min-h-20 items-center justify-between gap-5 max-[400px]:min-h-[68px] xl:min-h-[88px]`}>
        <Link to="/" className="flex min-h-11 items-center rounded-md">
          <Brand />
        </Link>
        {showNav ? (
          <nav aria-label={t("home.nav.main")} className="hidden items-center gap-8 text-sm text-muted lg:flex">
            <a href="#services" className="inline-flex min-h-11 items-center hover:text-ink">{t("home.nav.services")}</a>
            <a href="#access" className="inline-flex min-h-11 items-center hover:text-ink">{t("home.nav.portals")}</a>
          </nav>
        ) : null}
        <div className="flex items-center gap-2.5">
          <LanguageSwitch />
          <Button asChild className="hidden lg:inline-flex">
            <Link to="/login">{t("common.login")}</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

export function PublicLayout({ children, showNav }: { children: ReactNode; showNav?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-dvh">
      <a href="#main" className="absolute -top-24 z-50 bg-ivory p-3 focus:top-0">{t("common.skipToContent")}</a>
      <PublicHeader showNav={showNav} />
      {children}
    </div>
  );
}
