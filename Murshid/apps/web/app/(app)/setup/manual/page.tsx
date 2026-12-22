import { documentChecklist, manualAdvice, setupState } from "@murshid/core/onboarding";
import { Alert } from "@murshid/ui";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AdviceList } from "@/components/setup/advice";
import { ManualEntry } from "@/components/setup/manual-entry";
import { StateBadge } from "@/components/setup/state-badge";
import { StepNav } from "@/components/setup/step-nav";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { reachStepAction } from "../actions";

/** Step 5: for each missing document, a link, a record elsewhere or «does not apply». */
export default async function SetupManualPage() {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  if (!state.frameworks.length) redirect("/setup/frameworks");
  const t = await getTranslations("setup.manual");
  const ts = await getTranslations("setup.states");
  const tg = await getTranslations("setup.gaps");
  const text = await textPicker();
  const checklist = await documentChecklist(ctx);
  const domains = checklist.domains
    .map((d) => ({
      ...d,
      controls: d.controls
        .map((c) => ({ ...c, items: c.items.filter((i) => i.state === "missing" || i.state === "exempt") }))
        .filter((c) => c.items.length),
    }))
    .filter((d) => d.controls.length);

  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
      </div>
      <AdviceList id="setup-advice" advice={manualAdvice(checklist)} />
      {domains.length === 0 ? (
        <Alert tone="success">{t("nothing")}</Alert>
      ) : (
        <div className="flex flex-col gap-3">
          {domains.map((d, index) => {
            const missing = d.controls.reduce((n, c) => n + c.items.filter((i) => i.state === "missing").length, 0);
            return (
              <details key={`${d.frameworkCode}|${d.domainCode}`} open={index === 0} className="rounded-card border border-border bg-surface shadow-card">
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
                  <span className="min-w-0 font-semibold" dir="auto">
                    <bdi>{d.domainCode}</bdi> {text(d.title)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("missingCount", { count: missing })} · {tg("ready", { percent: d.summary.percent })}
                  </span>
                </summary>
                <ul className="flex flex-col divide-y divide-border border-t border-border">
                  {d.controls.flatMap((c) =>
                    c.items.map((item) => (
                      <li key={`${c.id}|${item.documentType}`} className="flex flex-col gap-2 p-4">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-medium">
                            <bdi>{c.code}</bdi>
                          </span>
                          <span>{text(item.label)}</span>
                          <StateBadge state={item.state} label={ts(item.state)} />
                        </div>
                        {item.exemption ? (
                          <p className="text-sm text-muted-foreground" dir="auto">
                            {item.exemption.reason}
                          </p>
                        ) : null}
                        <ManualEntry
                          controlId={c.id}
                          documentType={item.documentType}
                          exempt={item.state === "exempt"}
                          label={t("enterFor", { type: text(item.label), control: c.code })}
                          itemLabel={t("itemFor", { type: text(item.label), control: c.code })}
                          undoLabel={t("undoFor", { type: text(item.label), control: c.code })}
                        />
                      </li>
                    )),
                  )}
                </ul>
              </details>
            );
          })}
        </div>
      )}
      <StepNav back="/setup/gaps" next="/setup/assign" reach={reachStepAction} />
    </section>
  );
}
