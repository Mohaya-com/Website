import { assignAdvice, documentChecklist, proposeTasks, setupPeople, setupState } from "@murshid/core/onboarding";
import { documentTypeLabel } from "@murshid/shared";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AdviceList } from "@/components/setup/advice";
import { AssignForm } from "@/components/setup/assign-form";
import { FinishSetup } from "@/components/setup/finish";
import { ChecklistProgress } from "@/components/setup/progress";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

/** Step 6: one proposed task per control with missing documents, then «Finish». */
export default async function SetupAssignPage() {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  if (!state.frameworks.length) redirect("/setup/frameworks");
  const t = await getTranslations("setup.assign");
  const tg = await getTranslations("setup.gaps");
  const text = await textPicker();
  const [checklist, people] = await Promise.all([documentChecklist(ctx), setupPeople(ctx)]);
  const proposals = proposeTasks(checklist);

  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <AdviceList id="setup-advice" advice={assignAdvice(proposals)} />
      <AssignForm
        proposals={proposals.map((p) => ({
          controlId: p.controlId,
          label: `${p.frameworkCode} ${p.controlCode}`,
          title: text(p.controlTitle),
          documentTypes: p.documentTypes.map((key) => ({ key, label: text(documentTypeLabel(key)) })),
          groupId: p.groupId,
          ownerId: p.ownerId,
        }))}
        groups={people.groups.map((g) => ({ id: g.id, label: `${text(g.name)} (${g.code})` }))}
        members={people.members.map((m) => ({ id: m.id, label: m.name }))}
      />
      <div className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-card">
        <h3 className="ui-card-title text-lg">{t("finishHeading")}</h3>
        <ChecklistProgress summary={checklist.summary} label={tg("counts", { ...checklist.summary })} />
        <p className="text-sm text-muted-foreground">{t("finishHint")}</p>
        <FinishSetup />
      </div>
    </section>
  );
}
