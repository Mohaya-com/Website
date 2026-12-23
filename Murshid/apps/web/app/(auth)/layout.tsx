import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";
import { Logo } from "@/components/shell/logo";
import { currentTheme } from "@/lib/theme";

/**
 * Sign-in, MFA and the tenant chooser: a split screen. Classic puts a photo of Riyadh beside a dark
 * navy card with white fields; motion puts a navy panel with a large headline and a moving strip of
 * the product's areas beside a white card. Below the lg breakpoint only the form side shows.
 */
export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations("common");
  const ta = await getTranslations("auth");
  const tn = await getTranslations("nav");
  const theme = await currentTheme();
  const areas = ["advisor", "maturity", "roadmaps", "tasks", "evidence", "itsmShort", "reports"].map((k) => tn(k));

  const panel =
    theme === "motion" ? (
      <div className="relative hidden flex-col justify-between overflow-hidden bg-brand-navy px-12 py-12 text-white lg:flex">
        <div className="flex flex-col items-start gap-8">
          <Logo stacked onDark />
          <p className="flex items-center gap-3 text-sm text-[#c9d3e6]">
            <span aria-hidden className="size-2 rounded-full bg-gold-500 shadow-[0_0_0_4px_rgb(233_180_76/0.25)]" />
            {t("tagline")}
          </p>
        </div>
        <div>
          <p className="text-6xl leading-[1.1] font-medium xl:text-7xl">
            {ta("panelTitle")}
            <span className="block text-gold-500">{ta("panelTitleEm")}</span>
          </p>
          <p className="mt-6 max-w-md text-base leading-8 text-[#dce2ec]">{ta("panelBody")}</p>
        </div>
        <div aria-hidden className="-mx-12 overflow-hidden border-y border-white/15 py-4">
          <div className="flex w-max animate-[marquee_40s_linear_infinite] gap-10 text-2xl whitespace-nowrap text-white/80 rtl:animate-[marquee-rtl_40s_linear_infinite]">
            {[...areas, ...areas].map((area, i) => (
              <span key={i} className="flex items-center gap-10">
                {area}
                <span className="text-gold-500">✦</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    ) : (
      <div className="relative isolate hidden flex-col justify-between overflow-hidden bg-brand-navy bg-[url('/images/hero-riyadh.webp')] bg-cover bg-center px-12 py-14 lg:flex">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-linear-to-t from-[rgb(1_21_61/0.95)] via-[rgb(1_21_61/0.7)] to-[rgb(1_21_61/0.45)]"
        />
        <Logo stacked onDark />
        <div>
          <p className="flex items-center gap-3 text-sm text-[#c9d3e6] before:h-px before:w-8 before:bg-current">{t("tagline")}</p>
          <p className="mt-5 font-display text-6xl leading-[1.3] text-[#f4f1e8]">
            {ta("panelTitle")}
            <span className="block text-gold-500">{ta("panelTitleEm")}</span>
          </p>
          <p className="mt-4 max-w-md text-base leading-8 text-[#dce2ec]">{ta("panelBody")}</p>
        </div>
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
          <div
            className={
              theme === "motion"
                ? "w-full max-w-md"
                : "surface-box auth-box w-full max-w-md rounded-card shadow-[0_30px_60px_-30px_rgb(11_31_75/0.6)]"
            }
          >
            {children}
          </div>
        </main>
        <footer className="px-6 py-5 text-center text-xs text-muted-foreground">{t("tagline")}</footer>
      </div>
    </div>
  );
}
