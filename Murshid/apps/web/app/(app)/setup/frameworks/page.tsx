import { frameworkChoices, frameworksAdvice } from "@murshid/core/onboarding";
import { getFormatter, getTranslations } from "next-intl/server";
import { AdviceList } from "@/components/setup/advice";
import { FrameworksForm } from "@/components/setup/frameworks-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export default async function SetupFrameworksPage() {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const t = await getTranslations("setup.frameworks");
  const tf = await getTranslations("frameworks");
  const format = await getFormatter();
  const text = await textPicker();
  const choices = await frameworkChoices(ctx);
  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <AdviceList id="setup-advice" advice={frameworksAdvice(choices)} />
      <FrameworksForm
        choices={choices.map((c) => ({
          code: c.code,
          name: text(c.name),
          issuer: text(c.issuer),
          description: c.description ? text(c.description) : "",
          version: c.version,
          newest: c.versions[0]?.version ?? c.version,
          selected: c.selected,
          versions: c.versions.map((v, i) => ({
            version: v.version,
            label: [
              i === 0 ? t("newest", { version: v.version }) : v.version,
              v.status === "draft" ? tf("statusDraft") : null,
              v.effectiveDate ? t("effective", { date: format.dateTime(new Date(`${v.effectiveDate}T12:00:00Z`), { dateStyle: "medium" }) }) : null,
              v.isStub ? t("pending") : null,
            ]
              .filter(Boolean)
              .join(" · "),
            isStub: v.isStub,
            domainCount: v.domainCount,
            controlCount: v.controlCount,
          })),
        }))}
      />
    </section>
  );
}
