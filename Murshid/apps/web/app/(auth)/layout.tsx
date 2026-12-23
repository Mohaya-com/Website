import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";
import { SiqScene, TreasuryMark } from "@/components/shell/brand-scenes";
import { Logo } from "@/components/shell/logo";
import { currentTheme } from "@/lib/theme";

/**
 * Sign-in, MFA and the tenant chooser: a split screen, the form on cream like the website's contact
 * page. Beside it classic shows the website's opening picture, the Siq and the Treasury; motion shows
 * the mark with the Treasury in it. Below the lg breakpoint only the form side shows.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("common");
  const ta = await getTranslations("auth");
  const theme = await currentTheme();

  const words = (
    <div className="relative">
      <p className="flex items-center gap-3.5 text-sm text-navy-300 before:h-0.5 before:w-8.5 before:bg-brand-gold">{t("tagline")}</p>
      <p className="mt-5 font-display text-5xl leading-[1.3] font-medium text-brand-cream xl:text-6xl ltr:leading-[1.05] ltr:tracking-[-0.04em]">
        {ta("panelTitle")}
        <span className="block text-brand-gold">{ta("panelTitleEm")}</span>
      </p>
      <p className="mt-5 max-w-md text-base leading-8 text-navy-300">{ta("panelBody")}</p>
    </div>
  );
  const panel = (
    <div className="field-dark relative isolate hidden flex-col justify-between gap-8 overflow-hidden px-12 py-12 lg:flex">
      {theme === "motion" ? null : (
        <>
          <SiqScene className="absolute inset-x-0 top-0 -z-10 h-[72%]" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-navy-900 from-38% via-navy-900/60 via-52% to-transparent to-70%" />
        </>
      )}
      <Logo large onDark />
      {theme === "motion" ? <TreasuryMark className="mx-auto w-[min(60%,42vh)]" /> : null}
      {words}
    </div>
  );

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {panel}
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center gap-3 px-6 py-5">
          {/* On wide screens the panel beside the form carries the logo. */}
          <span className="lg:hidden">
            <Logo />
          </span>
          <span className="ms-auto">
            <LocaleSwitcher back="/sign-in" />
          </span>
        </header>
        <main id="main" className="flex flex-1 items-start justify-center px-4 py-8 sm:items-center">
          <div className="w-full max-w-md">
            {children}
          </div>
        </main>
        <footer className="px-6 py-5 text-center text-xs text-muted-foreground">{t("tagline")}</footer>
      </div>
    </div>
  );
}
