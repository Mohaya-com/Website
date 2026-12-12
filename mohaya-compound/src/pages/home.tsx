import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronLeft, Clock, House, LayoutGrid, Package, QrCode, ShieldCheck, Wrench, type LucideIcon } from "lucide-react";
import { DesertArt } from "@/components/brand/desert-art";
import { Button } from "@/components/ui/button";
import { container, PublicLayout } from "@/layouts/public-layout";

const eyebrow =
  "flex items-center gap-2.5 text-xs font-bold tracking-wide text-[#56654e] before:h-px before:w-[30px] before:shrink-0 before:bg-gold-line";

function IconBox({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-[52px] shrink-0 place-items-center rounded-md border border-sage-line bg-sage">
      <Icon aria-hidden="true" className="size-7" strokeWidth={1.65} />
    </span>
  );
}

export default function HomePage() {
  const { t } = useTranslation();

  const trust = [
    { icon: ShieldCheck, title: t("home.trust.privacyTitle"), sub: t("home.trust.privacySub") },
    { icon: Clock, title: t("home.trust.fastTitle"), sub: t("home.trust.fastSub") },
    { icon: House, title: t("home.trust.oneTitle"), sub: t("home.trust.oneSub") },
  ];
  const services = [
    { icon: QrCode, title: t("home.services.visitorsTitle"), body: t("home.services.visitorsBody"), detail: t("home.services.visitorsDetail") },
    { icon: Package, title: t("home.services.deliveryTitle"), body: t("home.services.deliveryBody"), detail: t("home.services.deliveryDetail") },
    { icon: Wrench, title: t("home.services.maintenanceTitle"), body: t("home.services.maintenanceBody"), detail: t("home.services.maintenanceDetail") },
  ];
  const roles = [
    { icon: House, role: "resident", title: t("home.roles.residentTitle"), sub: t("home.roles.residentSub") },
    { icon: ShieldCheck, role: "guard", title: t("home.roles.guardTitle"), sub: t("home.roles.guardSub") },
    { icon: LayoutGrid, role: "admin", title: t("home.roles.adminTitle"), sub: t("home.roles.adminSub") },
  ];

  return (
    <PublicLayout showNav>
      <main id="main">
        <div className={container}>
          {/* Hero */}
          <section aria-labelledby="hero-title" className="grid gap-6 pt-10 pb-6 md:grid-cols-2 md:gap-11 md:pt-16 md:pb-9 xl:gap-[75px]">
            <div className="animate-reveal self-center">
              <p className={eyebrow}>{t("home.eyebrow")}</p>
              <h1 id="hero-title" className="my-5 max-w-[650px] text-[clamp(39px,6.3vw,85px)] leading-[1.29] font-extrabold tracking-[-0.02em]">
                <span className="block">{t("tagline.line1")}</span>
                <span className="block">{t("tagline.line2")}</span>
                <span className="block text-olive">{t("tagline.line3")}</span>
              </h1>
              <p className="mb-7 max-w-[480px] text-[clamp(16px,1.8vw,20px)] text-muted">{t("home.lead")}</p>
              <div className="flex flex-wrap gap-3">
                <Button asChild size="lg" className="max-sm:w-full">
                  <Link to="/login">
                    {t("home.enterPortal")}
                    <ArrowLeft aria-hidden="true" className="ltr:rotate-180" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="secondary" className="max-sm:w-full">
                  <Link to="/register">{t("common.register")}</Link>
                </Button>
              </div>
              <p className="mt-3 text-xs text-muted">{t("home.fine")}</p>
            </div>

            <div className="relative isolate aspect-[1.1] w-full overflow-hidden rounded-xl bg-sand-deep md:aspect-[1.02] xl:min-h-[505px]">
              <DesertArt title={t("home.artTitle")} className="absolute inset-0" />
              <div className="absolute inset-x-5 bottom-4 flex items-center justify-between gap-2 rounded-sm bg-primary/90 px-4 py-3 text-xs text-white max-[400px]:inset-x-3">
                <strong className="text-[15px]">{t("home.artLabel")}</strong>
                <span>{t("home.artSub")}</span>
              </div>
            </div>
          </section>

          {/* Trust row */}
          <ul aria-label={t("home.trust.label")} className="mt-6 grid border-y border-line md:grid-cols-3">
            {trust.map(({ icon: Icon, title, sub }) => (
              <li key={title} className="flex items-center gap-3 border-b border-line py-4 last:border-0 md:border-b-0 md:border-e md:px-5 md:py-5 md:first:ps-0 md:last:border-e-0">
                <Icon aria-hidden="true" className="size-6 shrink-0" strokeWidth={1.65} />
                <div>
                  <strong className="block text-sm">{title}</strong>
                  <span className="block text-xs text-muted">{sub}</span>
                </div>
              </li>
            ))}
          </ul>

          {/* Services */}
          <section id="services" aria-labelledby="services-title" className="scroll-mt-24 py-16 md:py-[86px]">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className={eyebrow}>{t("home.services.eyebrow")}</p>
                <h2 id="services-title" className="mt-2 text-[clamp(26px,4vw,44px)] leading-[1.4] font-bold">{t("home.services.title")}</h2>
              </div>
              <p className="max-w-[390px] text-[15px] text-muted">{t("home.services.intro")}</p>
            </div>
            <div className="grid gap-3.5 md:grid-cols-3">
              {services.map(({ icon, title, body, detail }, i) => (
                <article key={title} className="flex min-h-[230px] flex-col rounded-lg border border-line bg-ivory p-6 transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-[#9eaa91] md:min-h-[245px] xl:p-[30px]">
                  <div className="flex items-center justify-between">
                    <IconBox icon={icon} />
                    <span className="num font-[Arial,sans-serif] text-[13px] text-[#6e775f]">0{i + 1}</span>
                  </div>
                  <h3 className="mt-5 mb-1 text-[21px] font-bold">{title}</h3>
                  <p className="text-sm text-muted">{body}</p>
                  <span className="mt-auto pt-4 text-xs font-bold text-[#48604c]">{detail}</span>
                </article>
              ))}
            </div>
          </section>
        </div>

        {/* Role portals */}
        <section id="access" aria-labelledby="access-title" className="scroll-mt-20 bg-mist py-16 md:py-[86px]">
          <div className={container}>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className={eyebrow}>{t("home.roles.eyebrow")}</p>
                <h2 id="access-title" className="mt-2 text-[clamp(26px,4vw,44px)] leading-[1.4] font-bold">{t("home.roles.title")}</h2>
              </div>
              <p className="max-w-[390px] text-[15px] text-muted">{t("home.roles.intro")}</p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {roles.map(({ icon, role, title, sub }) => (
                <Link
                  key={role}
                  to={`/login?role=${role}`}
                  className="flex min-h-[105px] items-center gap-3.5 rounded-[13px] border border-line bg-ivory p-5 text-start transition-[background-color,transform] duration-200 hover:-translate-y-0.5 hover:bg-[#f3f0e6] xl:p-6"
                >
                  <IconBox icon={icon} />
                  <span className="flex-1">
                    <strong className="block text-[17px]">{title}</strong>
                    <small className="block text-[13px] text-muted">{sub}</small>
                  </span>
                  <ChevronLeft aria-hidden="true" className="size-6 shrink-0 ltr:rotate-180" />
                </Link>
              ))}
            </div>
          </div>
        </section>

        <div className={container}>
          {/* Register CTA */}
          <section aria-labelledby="cta-title" className="py-16 md:py-[86px]">
            <div className="flex flex-col items-start gap-5 rounded-xl bg-forest p-8 text-ivory md:flex-row md:items-center md:justify-between md:p-[42px]">
              <div>
                <h2 id="cta-title" className="text-[clamp(25px,4vw,43px)] font-bold">{t("home.cta.title")}</h2>
                <p className="mt-2 text-[#cddbd0]">{t("home.cta.body")}</p>
              </div>
              <Button asChild variant="light" size="lg" className="shrink-0 max-sm:w-full">
                <Link to="/register">{t("common.register")}</Link>
              </Button>
            </div>
          </section>

          <footer className="pb-safe-6 flex flex-wrap justify-between gap-3 border-t border-line py-6 text-xs text-muted">
            <span>{t("home.footer.rights")}</span>
            <Link to="/privacy" className="inline-flex min-h-11 items-center hover:underline">{t("home.footer.privacy")}</Link>
          </footer>
        </div>
      </main>
    </PublicLayout>
  );
}
