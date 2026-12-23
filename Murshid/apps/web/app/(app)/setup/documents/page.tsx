import { documentChecklist, documentsAdvice, domainAdvice, setupState, subdomainsOf, type ChecklistItem } from "@murshid/core/onboarding";
import { evidenceRef, isGap, isKnownDocumentType } from "@murshid/shared";
import { Alert, Badge, cn } from "@murshid/ui";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { AdviceList } from "@/components/setup/advice";
import { BulkUpload } from "@/components/setup/bulk-upload";
import { ItemUpload } from "@/components/setup/item-upload";
import { ChecklistProgress } from "@/components/setup/progress";
import { StateBadge } from "@/components/setup/state-badge";
import { StepNav } from "@/components/setup/step-nav";
import { TextStatusBadge } from "@/components/text-status";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";
import { reachStepAction } from "../actions";

type TextStatus = "official" | "working" | "pending";

export default async function SetupDocumentsPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  if (!state.frameworks.length) redirect("/setup/frameworks");
  const mode = (await searchParams).mode === "domain" ? "domain" : "bulk";
  const t = await getTranslations("setup.documents");
  const ts = await getTranslations("setup.states");
  const tg = await getTranslations("setup.gaps");
  const tu = await getTranslations("setup.guide");
  const tt = await getTranslations("setup.tips");
  const text = await textPicker();
  const checklist = await documentChecklist(ctx);
  const domains = checklist.domains.filter((d) => d.controls.some((c) => c.items.length));
  const tipOf = (type: string) => (isKnownDocumentType(type) ? tt(type) : null);

  /** What one document is for: the maturity criteria it counts towards and QuPetra's guidance. */
  const guidance = (item: ChecklistItem, control: string) => {
    const tip = tipOf(item.documentType);
    if (!item.criteria.length && !tip) return null;
    return (
      <details className="text-sm">
        <summary className="cursor-pointer text-xs font-medium text-accent">
          {tu("whatFor", { type: text(item.label), control })}
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          {item.criteria.length ? (
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-semibold text-muted-foreground">{tu("counts")}</p>
              <ul className="flex flex-col gap-1.5">
                {item.criteria.map((criterion) => (
                  <li key={criterion.code} className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{tu("level", { level: criterion.level })}</Badge>
                    <span className="min-w-0" dir="auto">
                      {text(criterion.text)}
                    </span>
                    <TextStatusBadge status={criterion.textStatus as TextStatus} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {tip ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-semibold text-muted-foreground">{tt("title")}</p>
              <p>{tip}</p>
            </div>
          ) : null}
        </div>
      </details>
    );
  };

  return (
    <section aria-labelledby="setup-step" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="setup-step" className="ui-card-title text-xl">
          {t("heading")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("hint", { level: checklist.targetLevel })}</p>
      </div>
      <ChecklistProgress
        summary={checklist.summary}
        label={t("progress", { held: checklist.summary.held + checklist.summary.exempt, required: checklist.summary.required })}
      />
      <AdviceList id="setup-advice" advice={documentsAdvice(checklist)} />
      {domains.length === 0 ? (
        <Alert tone="warning">{t("noControls")}</Alert>
      ) : (
        <>
          <nav aria-label={t("modes")} className="flex flex-wrap gap-2">
            {(["bulk", "domain"] as const).map((m) => (
              <Link
                key={m}
                href={m === "bulk" ? "/setup/documents" : "/setup/documents?mode=domain"}
                aria-current={mode === m ? "page" : undefined}
                className={cn(
                  "rounded-full border px-4 py-1.5 text-sm",
                  mode === m ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface hover:bg-muted",
                )}
              >
                {m === "bulk" ? t("modeBulk") : t("modeDomain")}
              </Link>
            ))}
          </nav>
          {mode === "bulk" ? (
            <BulkUpload
              controls={domains.flatMap((d) =>
                d.controls
                  .filter((c) => c.items.length)
                  .map((c) => ({
                    id: c.id,
                    label: `${c.code} ${text(c.title)}`.trim(),
                    group: `${d.frameworkCode} ${d.domainCode} ${text(d.title)}`.trim(),
                    types: c.items.map((i) => ({ key: i.documentType, label: text(i.label), tip: tipOf(i.documentType) })),
                  })),
              )}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {domains.map((d, index) => {
                const groups = subdomainsOf(d);
                const domainKey = `${d.frameworkCode}-${d.domainCode}`;
                return (
                  <details key={domainKey} open={index === 0} className="rounded-card border border-border bg-surface shadow-card">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4">
                      <span className="min-w-0 font-semibold" dir="auto">
                        <bdi>{d.domainCode}</bdi> {text(d.title)}
                      </span>
                      <span className="text-xs text-muted-foreground">{tg("ready", { percent: d.summary.percent })}</span>
                    </summary>
                    <div className="flex flex-col gap-4 border-t border-border p-4">
                      <AdviceList id={`advice-${domainKey}`} advice={domainAdvice(d)} variant="inline" />
                      {groups.map((g) => (
                        <div key={g.parent?.code ?? "direct"} className="flex flex-col gap-3">
                          {g.parent ? (
                            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
                              <h3 className="text-sm font-semibold" dir="auto">
                                <span>{tu("subdomain")}</span> <bdi>{g.parent.code}</bdi> {text(g.parent.title)}
                              </h3>
                              <span className="text-xs text-muted-foreground">
                                {tu("subdomainSummary", {
                                  held: g.summary.held + g.summary.exempt,
                                  required: g.summary.required,
                                  controls: g.controls.length,
                                })}
                              </span>
                            </div>
                          ) : groups.length > 1 ? (
                            <h3 className="border-b border-border pb-2 text-sm font-semibold">{tu("directControls")}</h3>
                          ) : null}
                          <ul className="flex flex-col gap-3">
                            {g.controls.map((c) => (
                              <li key={c.id} className="flex flex-col gap-2 rounded-2xl border border-border p-3">
                                <p className="text-sm font-medium" dir="auto">
                                  <bdi>{c.code}</bdi> {text(c.title)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {c.requirements.pending
                                    ? tu("requirementsPending", { count: c.requirements.pending })
                                    : c.requirements.total === 0
                                      ? tu("noRequirements")
                                      : null}
                                </p>
                                <ul className="flex flex-col gap-2">
                                  {c.items.map((item) => (
                                    <li key={item.documentType} className="flex flex-col gap-2 rounded-2xl bg-muted/50 px-3 py-2">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                                          <span className="min-w-0">{text(item.label)}</span>
                                          <StateBadge state={item.state} label={ts(item.state)} />
                                          {item.evidence ? (
                                            <Link
                                              href={`/evidence/${item.evidence.id}`}
                                              className="text-xs text-accent underline-offset-4 hover:underline"
                                            >
                                              {evidenceRef(item.evidence.number)}
                                            </Link>
                                          ) : null}
                                        </span>
                                        {isGap(item.state) || item.state === "exempt" ? (
                                          <ItemUpload
                                            controlId={c.id}
                                            documentType={item.documentType}
                                            label={t("uploadFor", { type: text(item.label), control: c.code })}
                                          />
                                        ) : null}
                                      </div>
                                      {guidance(item, c.code)}
                                    </li>
                                  ))}
                                </ul>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </>
      )}
      <StepNav back="/setup/teams" next="/setup/gaps" reach={reachStepAction} />
    </section>
  );
}
