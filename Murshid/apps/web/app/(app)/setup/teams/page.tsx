import { domainResponsibilities, setupPeople, setupState, teamsAdvice } from "@murshid/core/onboarding";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AdviceList } from "@/components/setup/advice";
import { TeamsForm } from "@/components/setup/teams-form";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export default async function SetupTeamsPage() {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  if (!state.frameworks.length) redirect("/setup/frameworks");
  const t = await getTranslations("setup.teams");
  const text = await textPicker();
  const [domains, people] = await Promise.all([domainResponsibilities(ctx), setupPeople(ctx)]);
  const frameworks = state.frameworks.map((code) => ({
    code,
    name: text(domains.find((d) => d.frameworkCode === code)?.frameworkName) || code,
  }));
  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <AdviceList id="setup-advice" advice={teamsAdvice(domains, people)} />
      <TeamsForm
        frameworks={frameworks}
        domains={domains.map((d) => ({
          frameworkCode: d.frameworkCode,
          domainCode: d.domainCode,
          title: text(d.title),
          controlCount: d.controlCount,
          groupId: d.groupId,
          ownerId: d.ownerId,
        }))}
        groups={people.groups.map((g) => ({ id: g.id, label: `${text(g.name)} (${g.code})` }))}
        members={people.members.map((m) => ({ id: m.id, label: m.name, hint: m.jobTitle ? text(m.jobTitle) : m.email }))}
      />
    </section>
  );
}
