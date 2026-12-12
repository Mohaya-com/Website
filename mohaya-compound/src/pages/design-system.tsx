import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, PackageCheck, ShieldCheck, Truck, UserRoundCheck, Wrench, X } from "lucide-react";
import { Brand } from "@/components/brand/logo";
import { DesertArt } from "@/components/brand/desert-art";
import { LanguageSwitch } from "@/components/language-switch";
import { Button } from "@/components/ui/button";
import { Card, StatTile } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";

const SWATCHES = [
  ["Primary", "#183C34", "bg-primary text-white"],
  ["Secondary", "#16876B", "bg-secondary text-white"],
  ["Sand", "#E6D3AC", "bg-sand text-ink"],
  ["Background", "#F7F3EA", "bg-paper text-ink border border-line"],
  ["Accent Gold", "#BFA36D", "bg-gold text-forest"],
  ["Dark Green", "#102F29", "bg-forest text-white"],
  ["Warning", "#B9842F", "bg-warning text-white"],
  ["Error", "#C44740", "bg-error text-white"],
] as const;

/** Living reference of the design tokens and core components (Phase 1). */
export default function DesignSystemPage() {
  const { t } = useTranslation();
  const [showError, setShowError] = useState(true);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex min-h-20 w-[min(1240px,calc(100%-40px))] items-center justify-between gap-4">
          <Brand />
          <LanguageSwitch />
        </div>
      </header>

      <main id="main" className="mx-auto grid w-[min(1240px,calc(100%-40px))] gap-12 py-10 md:py-16">
        <section className="grid items-center gap-8 md:grid-cols-2">
          <div>
            <p className="flex items-center gap-2.5 text-xs font-bold tracking-wide text-[#56654e] before:h-px before:w-[30px] before:bg-gold-line">
              {t("designSystem.title")}
            </p>
            <h1 className="mt-4 text-[clamp(40px,6vw,76px)] font-extrabold leading-[1.25] tracking-tight">
              <span className="block">{t("tagline.line1")}</span>
              <span className="block">{t("tagline.line2")}</span>
              <span className="block text-olive">{t("tagline.line3")}</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-muted">{t("designSystem.subtitle")}</p>
          </div>
          <div className="relative aspect-[1.05] w-full md:min-h-72 overflow-hidden rounded-xl bg-sand-deep">
            <DesertArt title={t("brand.full")} className="absolute inset-0" />
          </div>
        </section>

        <section aria-labelledby="ds-colors">
          <h2 id="ds-colors" className="mb-4 text-2xl font-bold">{t("designSystem.colors")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SWATCHES.map(([name, hex, cls]) => (
              <div key={name} className={`flex min-h-28 flex-col justify-end rounded-lg p-4 ${cls}`}>
                <strong className="text-sm">{name}</strong>
                <span dir="ltr" className="num text-xs opacity-85">{hex}</span>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="ds-type" className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 id="ds-type" className="mb-4 text-2xl font-bold">{t("designSystem.typography")}</h2>
            <p className="text-5xl font-extrabold leading-tight">مجمع المحيا</p>
            <p className="text-3xl font-bold">Mohaya Compound</p>
            <p className="mt-2 text-base">Noto Sans Arabic — 400 · 500 · 700 · 800</p>
            <p className="text-sm text-muted">١٢٣٤٥ · 12345 · فيلا 27</p>
          </Card>

          <Card>
            <h2 className="mb-4 text-2xl font-bold">{t("designSystem.buttons")}</h2>
            <div className="flex flex-wrap gap-3">
              <Button>
                {t("designSystem.primary")}
                <ArrowLeft className="ltr:rotate-180" aria-hidden="true" />
              </Button>
              <Button variant="secondary">{t("designSystem.secondary")}</Button>
              <Button variant="danger">{t("designSystem.danger")}</Button>
              <Button variant="link">{t("designSystem.ghost")}</Button>
              <Button loading>{t("common.loading")}</Button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Button size="xl" className="flex-col gap-1 py-4">
                <Truck aria-hidden="true" className="!size-7" />
                {t("roles.SECURITY_GUARD")}
              </Button>
              <Button size="xl" variant="secondary" className="flex-col gap-1 py-4">
                <UserRoundCheck aria-hidden="true" className="!size-7" />
                {t("roles.RESIDENT")}
              </Button>
            </div>
          </Card>
        </section>

        <section className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="mb-4 text-2xl font-bold">{t("designSystem.forms")}</h2>
            <div className="grid gap-4">
              <Field label={t("designSystem.sampleField")} hint={t("designSystem.sampleHint")} required>
                {({ id, describedBy, invalid }) => <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} />}
              </Field>
              <Field label={t("common.villaNumber")} error={showError ? t("designSystem.sampleError") : undefined} required>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} inputMode="numeric" aria-describedby={describedBy} aria-invalid={invalid} onChange={() => setShowError(false)} />
                )}
              </Field>
              <Button block>{t("common.confirm")}</Button>
            </div>
          </Card>

          <Card>
            <h2 className="mb-4 text-2xl font-bold">{t("designSystem.feedback")}</h2>
            <div className="mb-4 flex flex-wrap gap-2">
              <Badge tone="success">{t("status.normal")}</Badge>
              <Badge tone="warning">{t("status.approaching")}</Badge>
              <Badge tone="error">{t("status.overdue")}</Badge>
            </div>
            <Alert
              title={t("designSystem.alertTitle")}
              actions={
                <>
                  <Button size="sm"><Check aria-hidden="true" />{t("designSystem.received")}</Button>
                  <Button size="sm" variant="secondary"><X aria-hidden="true" />{t("designSystem.notMine")}</Button>
                </>
              }
            >
              {t("designSystem.alertBody")}
            </Alert>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <StatTile label={t("roles.SECURITY_GUARD")} value={12} />
              <StatTile label={t("status.approaching")} value={3} tone="warning" />
              <StatTile label={t("status.overdue")} value={1} tone="error" />
            </div>
          </Card>
        </section>

        <section aria-labelledby="ds-cards">
          <h2 id="ds-cards" className="mb-4 text-2xl font-bold">{t("designSystem.cards")}</h2>
          <div className="grid gap-3.5 md:grid-cols-3">
            {[ShieldCheck, PackageCheck, Wrench].map((Icon, i) => (
              <Card key={i} className="flex min-h-56 flex-col transition-transform hover:-translate-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="grid size-13 place-items-center rounded-md border border-sage-line bg-sage">
                    <Icon aria-hidden="true" className="size-7" strokeWidth={1.65} />
                  </span>
                  <span className="num font-[Arial,sans-serif] text-sm text-[#6e775f]">0{i + 1}</span>
                </div>
                <h3 className="mt-5 text-xl font-bold">{t(`roles.${(["RESIDENT", "SECURITY_GUARD", "ADMIN"] as const)[i]}`)}</h3>
                <p className="text-sm text-muted">{t("designSystem.subtitle")}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
