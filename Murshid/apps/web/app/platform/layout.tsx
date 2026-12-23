import { isPlatformAdmin } from "@murshid/core";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Logo } from "@/components/shell/logo";
import { LocaleSwitcher } from "@/components/shell/locale-switcher";
import { currentSession } from "@/lib/context";

export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  if (!(await isPlatformAdmin(session.userId))) redirect("/forbidden");
  const t = await getTranslations("common");
  const tp = await getTranslations("platform");
  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2"
      >
        {t("skipToContent")}
      </a>
      <header className="nav-dark mx-3 mt-3.5 flex h-16 items-center justify-between gap-4 rounded-[2rem] bg-bar px-5 md:mx-6">
        <Logo onDark />
        <nav aria-label={tp("navLabel")} className="flex min-w-0 items-center gap-3 text-sm">
          <Link href="/platform/tenants" className="font-display hover:text-brand-gold">
            {tp("nav.tenants")}
          </Link>
          <Link href="/platform/benchmark" className="font-display hover:text-brand-gold">
            {tp("nav.benchmark")}
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-3 text-sm">
          <a href="/dashboard" className="font-display hover:text-brand-gold">
            {t("goHome")}
          </a>
          <LocaleSwitcher back="/platform/tenants" />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl p-6">
        {children}
      </main>
    </div>
  );
}
