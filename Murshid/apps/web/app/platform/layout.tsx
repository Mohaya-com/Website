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
    <div className="min-h-dvh bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2"
      >
        {t("skipToContent")}
      </a>
      <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-surface px-4">
        <Logo />
        <nav aria-label={tp("navLabel")} className="flex min-w-0 items-center gap-3 text-sm">
          <Link href="/platform/tenants" className="underline">
            {tp("nav.tenants")}
          </Link>
          <Link href="/platform/benchmark" className="underline">
            {tp("nav.benchmark")}
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-3 text-sm">
          <a href="/dashboard" className="underline">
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
