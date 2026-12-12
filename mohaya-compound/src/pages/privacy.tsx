import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { container, PublicLayout } from "@/layouts/public-layout";
import { cn } from "@/lib/utils";

const SECTIONS = ["who", "collect", "why", "access", "retention", "protection", "rights", "contact"] as const;

export default function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <PublicLayout>
      <main id="main" className={cn(container, "pt-8 pb-16 md:pt-12")}>
        <Link to="/" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary hover:underline">
          <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          {t("privacy.back")}
        </Link>
        <div className="mt-4 grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14">
          <nav aria-label={t("privacy.contents")} className="hidden lg:block">
            <div className="sticky top-6 rounded-lg border border-line bg-ivory p-4">
              <p className="mb-2 text-xs font-bold tracking-wide text-muted">{t("privacy.contents")}</p>
              <ol className="grid gap-0.5 text-sm">
                {SECTIONS.map((s, i) => (
                  <li key={s}>
                    <a href={`#${s}`} className="flex min-h-11 items-center gap-2 rounded-sm px-2 hover:bg-mist">
                      <span className="num w-5 text-muted">{i + 1}</span>{t(`privacy.s.${s}.title`)}
                    </a>
                  </li>
                ))}
              </ol>
            </div>
          </nav>
          <article className="max-w-[760px]">
            <h1 className="text-[clamp(30px,4.4vw,46px)] leading-tight font-extrabold">{t("privacy.title")}</h1>
            <p className="num mt-2 text-sm text-muted">{t("privacy.updated")}</p>
            <Alert tone="warning" title={t("privacy.draftTitle")} className="mt-6">{t("privacy.draftBody")}</Alert>
            <p className="mt-6 text-lg leading-relaxed">{t("privacy.intro")}</p>
            {SECTIONS.map((s, i) => {
              const items = t(`privacy.s.${s}.items`, { returnObjects: true, defaultValue: [] }) as string[];
              return (
                <section key={s} id={s} aria-labelledby={`${s}-h`} className="scroll-mt-6 border-t border-line pt-6 mt-8">
                  <h2 id={`${s}-h`} className="flex items-baseline gap-3 text-xl font-extrabold">
                    <span className="num text-gold-line">{i + 1}</span>{t(`privacy.s.${s}.title`)}
                  </h2>
                  <p className="mt-3 leading-relaxed text-ink/85">{t(`privacy.s.${s}.body`)}</p>
                  {Array.isArray(items) && items.length ? (
                    <ul className="mt-3 grid gap-2 ps-5 leading-relaxed text-ink/85 marker:text-gold list-disc">
                      {items.map((x) => <li key={x}>{x}</li>)}
                    </ul>
                  ) : null}
                </section>
              );
            })}
          </article>
        </div>
      </main>
    </PublicLayout>
  );
}
