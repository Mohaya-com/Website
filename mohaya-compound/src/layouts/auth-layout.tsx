import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { Brand } from "@/components/brand/logo";
import { DesertArt } from "@/components/brand/desert-art";
import { LanguageSwitch } from "@/components/language-switch";

/** Split layout for login/registration: form column + desert art panel (art hidden on small screens). */
export function AuthLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="flex min-h-dvh flex-col">
        <header className="pt-safe flex min-h-20 items-center justify-between gap-4 px-5 sm:px-10">
          <Link to="/" aria-label={t("brand.full")} className="rounded-md">
            <Brand />
          </Link>
          <LanguageSwitch />
        </header>
        <main id="main" className="pb-safe flex flex-1 items-start justify-center px-5 py-6 sm:items-center sm:px-10 sm:py-10">
          <div className={wide ? "w-full max-w-[640px]" : "w-full max-w-[440px]"}>{children}</div>
        </main>
        <p className="flex items-center justify-center gap-2 px-5 pb-6 text-xs text-muted">
          <ShieldCheck aria-hidden="true" className="size-4" />
          {t("auth.secureNote")}
        </p>
      </div>

      <aside aria-hidden="true" className="relative hidden overflow-hidden bg-sand-deep lg:block">
        <DesertArt title="" className="absolute inset-0" />
        <div className="absolute inset-x-8 bottom-8 rounded-md bg-primary/90 p-6 text-white xl:inset-x-12 xl:bottom-12">
          <p className="text-2xl font-bold leading-snug">{t("auth.sideTitle")}</p>
          <p className="mt-1 text-sm text-[#cddbd0]">{t("auth.sideBody")}</p>
        </div>
      </aside>
    </div>
  );
}
