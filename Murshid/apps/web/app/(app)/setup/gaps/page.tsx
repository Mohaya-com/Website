import { documentChecklist, gapsAdvice, setupState } from "@murshid/core/onboarding";
import { CHECKLIST_STATES, isGap, sortDocumentTypes } from "@murshid/shared";
import { Alert, cn, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AdviceList } from "@/components/setup/advice";
import { StateBadge } from "@/components/setup/state-badge";
import { StepNav } from "@/components/setup/step-nav";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { reachStepAction } from "../actions";

/** Step 4: per domain, a control × document matrix of where each required document stands. */
export default async function SetupGapsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  if (!state.frameworks.length) redirect("/setup/frameworks");
  const onlyGaps = (await searchParams).show !== "all";
  const t = await getTranslations("setup.gaps");
  const ts = await getTranslations("setup.states");
  const td = await getTranslations("setup.documents");
  const text = await textPicker();
  const checklist = await documentChecklist(ctx);

  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint", { level: checklist.targetLevel })}</p>
      </div>
      <AdviceList id="setup-advice" advice={gapsAdvice(checklist)} />

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {checklist.frameworks.map((f) => (
          <li key={f.code} className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4 shadow-card">
            <p className="font-semibold" dir="auto">
              {text(f.name)}
            </p>
            {f.isStub || f.summary.required === 0 ? (
              <p className="text-sm text-muted-foreground">{t("pendingFramework")}</p>
            ) : (
              <>
                <p className="ui-num text-3xl">{t("ready", { percent: f.summary.percent })}</p>
                <p className="text-xs text-muted-foreground">{t("counts", { ...f.summary })}</p>
              </>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground">{t("filter")}</p>
        {[
          { key: "gaps", href: "/setup/gaps", label: t("onlyGaps"), on: onlyGaps },
          { key: "all", href: "/setup/gaps?show=all", label: t("all"), on: !onlyGaps },
        ].map((f) => (
          <Link
            key={f.key}
            href={f.href}
            aria-current={f.on ? "page" : undefined}
            className={cn("rounded-full border px-4 py-1.5 text-sm", f.on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-muted")}
          >
            {f.label}
          </Link>
        ))}
        <ul className="ms-auto flex flex-wrap gap-2" aria-label={t("legend")}>
          {CHECKLIST_STATES.map((s) => (
            <li key={s}>
              <StateBadge state={s} label={ts(s)} />
            </li>
          ))}
        </ul>
      </div>

      {checklist.domains
        .filter((d) => d.controls.some((c) => c.items.length))
        .map((d) => {
          const types = sortDocumentTypes(d.controls.flatMap((c) => c.items.map((i) => i.documentType)));
          const controls = onlyGaps ? d.controls.filter((c) => c.items.some((i) => isGap(i.state))) : d.controls.filter((c) => c.items.length);
          const domainLabel = `${d.domainCode} ${text(d.title)}`.trim();
          return (
            <div key={`${d.frameworkCode}|${d.domainCode}`} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold" dir="auto">
                  <bdi>{d.frameworkCode}</bdi> · <bdi>{d.domainCode}</bdi> {text(d.title)}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t("ready", { percent: d.summary.percent })} · {t("counts", { ...d.summary })}
                </p>
              </div>
              {controls.length === 0 ? (
                <Alert tone="success">{t("noGaps")}</Alert>
              ) : (
                <Table scrollLabel={t("matrix", { domain: domainLabel })}>
                  <caption className="sr-only">{t("matrix", { domain: domainLabel })}</caption>
                  <THead>
                    <TR>
                      <TH>{td("control")}</TH>
                      {types.map((type) => {
                        const label = d.controls.flatMap((c) => c.items).find((i) => i.documentType === type)!.label;
                        return <TH key={type}>{text(label)}</TH>;
                      })}
                    </TR>
                  </THead>
                  <TBody>
                    {controls.map((c) => (
                      <TR key={c.id}>
                        <TH scope="row" className="font-medium">
                          <span className="flex min-w-0 flex-col">
                            <bdi>{c.code}</bdi>
                            {text(c.title) ? (
                              <span className="text-xs font-normal text-muted-foreground" dir="auto">
                                {text(c.title)}
                              </span>
                            ) : null}
                          </span>
                        </TH>
                        {types.map((type) => {
                          const item = c.items.find((i) => i.documentType === type);
                          return (
                            <TD key={type}>
                              {item ? (
                                <StateBadge state={item.state} label={ts(item.state)} compact />
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  <span aria-hidden>—</span>
                                  <span className="sr-only">{t("notAsked")}</span>
                                </span>
                              )}
                            </TD>
                          );
                        })}
                      </TR>
                    ))}
                  </TBody>
                </Table>
              )}
            </div>
          );
        })}

      <StepNav back="/setup/documents" next="/setup/manual" reach={reachStepAction} />
    </section>
  );
}
