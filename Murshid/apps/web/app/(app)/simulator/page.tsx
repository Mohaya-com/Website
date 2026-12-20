import { simulateCompletion, simulateSlip, simulationOptions, type CompletionResult, type SlipResult } from "@murshid/core/simulation";
import { Alert, Badge, Button, Input, Label, PageHeader, Select, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { isId } from "@/components/itsm/labels";
import { Section } from "@/components/itsm/parts";
import { LevelBadge } from "@/components/level-badge";
import { actionError } from "@/lib/action";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("simulator"))("title") };
}

type Params = { fw?: string; mode?: string; task?: string | string[]; team?: string; months?: string };

export default async function SimulatorPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { ctx } = await requirePage("report:read", { tenantWide: true });
  const sp = await searchParams;
  const t = await getTranslations("simulator");
  const format = await getFormatter();
  const text = await textPicker();
  const fw = sp.fw && isId(sp.fw) ? sp.fw : undefined;
  const options = await simulationOptions(ctx, fw);
  const framework = options.frameworks.find((f) => f.id === fw) ?? options.frameworks[0];
  const chosen = (Array.isArray(sp.task) ? sp.task : sp.task ? [sp.task] : []).filter(isId);
  const [teamKind, teamId] = (sp.team ?? "").split(":");
  const months = Math.max(1, Math.min(24, Number(sp.months) || 2));
  const lvl = (v: number | null) => (v === null ? "—" : format.number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const pct = (v: number | null) => (v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 }));
  const day = (iso: string | null) => (iso ? format.dateTime(new Date(`${iso}T12:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");

  let completion: CompletionResult | null = null;
  let slip: SlipResult | null = null;
  let error: string | null = null;
  if (framework) {
    try {
      if (sp.mode === "completion" && chosen.length) completion = await simulateCompletion(ctx, { frameworkId: framework.id, taskIds: chosen });
      if (sp.mode === "slip" && (teamKind === "group" || teamKind === "department") && teamId && isId(teamId))
        slip = await simulateSlip(ctx, { frameworkId: framework.id, team: { kind: teamKind, id: teamId }, months });
    } catch (e) {
      const r = await actionError(e);
      error = r.ok ? null : r.message;
    }
  }

  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Alert className="mb-4">{t("note")}</Alert>
      {!framework ? (
        <p className="text-sm text-muted-foreground">{t("noFramework")}</p>
      ) : (
        <>
          {options.frameworks.length > 1 ? (
            <form method="get" action="/simulator" className="mb-4 flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fw">{t("framework")}</Label>
                <Select id="fw" name="fw" defaultValue={framework.id}>
                  {options.frameworks.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.code} · {text(f.name)}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" variant="outline">
                {t("change")}
              </Button>
            </form>
          ) : null}
          {error ? (
            <Alert tone="error" className="mb-4" role="alert">
              {error}
            </Alert>
          ) : null}
          <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Section title={t("slip.title")}>
              <p className="mb-3 text-xs text-muted-foreground">{t("slip.hint", { deadline: day(options.deadline) })}</p>
              <form method="get" action="/simulator" className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="fw" value={framework.id} />
                <input type="hidden" name="mode" value="slip" />
                <div className="flex min-w-0 flex-col gap-1.5">
                  <Label htmlFor="team">{t("slip.team")}</Label>
                  <Select id="team" name="team" defaultValue={sp.team ?? ""} required>
                    <option value="">{t("slip.choose")}</option>
                    <optgroup label={t("slip.groups")}>
                      {options.teams.map((g) => (
                        <option key={g.id} value={`group:${g.id}`}>
                          {text(g.name)}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t("slip.departments")}>
                      {options.departments.map((d) => (
                        <option key={d.id} value={`department:${d.id}`}>
                          {text(d.name)}
                        </option>
                      ))}
                    </optgroup>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="months">{t("slip.months")}</Label>
                  <Input id="months" name="months" type="number" min={1} max={24} defaultValue={String(months)} className="w-24" dir="ltr" />
                </div>
                <Button type="submit">{t("slip.submit")}</Button>
              </form>
            </Section>
            <Section title={t("completion.title")}>
              <p className="mb-3 text-xs text-muted-foreground">{t("completion.hint")}</p>
              <form method="get" action="/simulator" className="flex flex-col gap-3">
                <input type="hidden" name="fw" value={framework.id} />
                <input type="hidden" name="mode" value="completion" />
                <fieldset className="relative max-h-72 overflow-y-auto rounded-md border border-border p-3" tabIndex={0} aria-label={t("completion.tasks")}>
                  <legend className="sr-only">{t("completion.tasks")}</legend>
                  {options.tasks.length === 0 ? <p className="text-sm text-muted-foreground">{t("completion.noTasks")}</p> : null}
                  <ul className="flex flex-col gap-1.5">
                    {options.tasks.map((task) => (
                      <li key={task.id}>
                        <label className="flex items-start gap-2 text-sm">
                          <input type="checkbox" name="task" value={task.id} defaultChecked={chosen.includes(task.id)} className="mt-1 size-4 shrink-0" />
                          <span className="min-w-0">
                            <bdi className="font-mono text-xs">{task.ref}</bdi> {text(task.title)}
                            <span className="block text-xs text-muted-foreground">
                              {task.controlCode ? <bdi>{task.controlCode}</bdi> : null}
                              {task.dueDate ? ` · ${t("completion.due", { date: day(task.dueDate) })}` : null}
                              {task.criteria ? "" : ` · ${t("completion.noCriteria")}`}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
                <div>
                  <Button type="submit">{t("completion.submit")}</Button>
                </div>
              </form>
            </Section>
          </div>

          {slip ? (
            <Section title={t("slip.result", { team: text(slip.teamName), months: slip.months })} className="mb-6">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {slip.meetsDeadlineAfter === null ? (
                  <Badge variant="muted">{t("slip.noDeadline")}</Badge>
                ) : slip.meetsDeadlineAfter ? (
                  <Badge variant="success">{t("slip.meets")}</Badge>
                ) : (
                  <Badge variant="destructive">{t("slip.misses")}</Badge>
                )}
                <span className="text-sm text-muted-foreground">{t("slip.teamTasks", { count: slip.teamTasks, pushed: slip.pushedByDependency })}</span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label={t("slip.deadline")} value={<span className="text-base">{day(slip.deadline)}</span>} />
                <Stat label={t("slip.finish")} value={<span className="text-base">{day(slip.finishAfter)}</span>} hint={t("slip.before", { value: day(slip.finishBefore) })} />
                <Stat label={t("slip.lateTasks")} value={format.number(slip.lateTasksAfter)} hint={t("slip.before", { value: format.number(slip.lateTasksBefore) })} />
                <Stat
                  label={t("slip.maturityAtDeadline")}
                  value={lvl(slip.maturityAtDeadline?.after ?? null)}
                  hint={t("slip.before", { value: lvl(slip.maturityAtDeadline?.before ?? null) })}
                />
              </div>
              {slip.milestones.length ? (
                <div className="mt-4">
                  <h3 className="mb-2 text-sm font-semibold">{t("slip.milestones")}</h3>
                  <Table scrollLabel={t("slip.milestones")}>
                    <THead>
                      <tr>
                        <TH>{t("slip.milestone")}</TH>
                        <TH>{t("slip.due")}</TH>
                        <TH>{t("slip.readyBefore")}</TH>
                        <TH>{t("slip.readyAfter")}</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {slip.milestones.map((m) => (
                        <TR key={m.id}>
                          <TD>{text(m.title)}</TD>
                          <TD className="whitespace-nowrap">{day(m.dueDate)}</TD>
                          <TD className="whitespace-nowrap">{day(m.before)}</TD>
                          <TD className="whitespace-nowrap">
                            {day(m.after)} {m.newlyLate ? <Badge variant="destructive">{t("slip.newlyLate")}</Badge> : null}
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              ) : null}
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold">{t("slip.shifted", { count: slip.shifted.length })}</h3>
                {slip.shifted.length ? (
                  <Table scrollLabel={t("slip.shifted", { count: slip.shifted.length })}>
                    <THead>
                      <tr>
                        <TH>{t("slip.task")}</TH>
                        <TH>{t("slip.oldDue")}</TH>
                        <TH>{t("slip.newDue")}</TH>
                        <TH>{t("slip.cause")}</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {slip.shifted.map((s) => (
                        <TR key={s.id}>
                          <TD>
                            <Link href={`/tasks/${s.id}`} className="text-accent hover:underline">
                              <bdi className="font-mono text-xs">{s.ref}</bdi> <span>{text(s.title)}</span>
                            </Link>
                          </TD>
                          <TD className="whitespace-nowrap">{day(s.oldDue)}</TD>
                          <TD className="whitespace-nowrap">
                            {day(s.newDue)} <span className="text-xs text-muted-foreground">{t("slip.shiftDays", { days: s.shiftDays })}</span>
                          </TD>
                          <TD>
                            <Badge variant={s.cause === "slipped" ? "warning" : "muted"}>{t(`slip.causes.${s.cause}`)}</Badge>
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                ) : (
                  <p className="text-sm text-muted-foreground">{t("slip.nothingShifted")}</p>
                )}
              </div>
            </Section>
          ) : null}

          {completion ? (
            <Section title={t("completion.result", { count: completion.tasks })} className="mb-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat label={t("completion.levelBefore")} value={lvl(completion.framework.before)} />
                <Stat label={t("completion.levelAfter")} value={<LevelBadge level={completion.framework.after} label={lvl(completion.framework.after)} className="text-base" />} />
                <Stat label={t("completion.atTargetBefore")} value={pct(completion.framework.atTargetBefore)} />
                <Stat label={t("completion.atTargetAfter")} value={pct(completion.framework.atTargetAfter)} />
              </div>
              {completion.withoutCriteria ? (
                <p className="mt-3 text-xs text-muted-foreground">{t("completion.withoutCriteria", { count: completion.withoutCriteria })}</p>
              ) : null}
              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">{t("completion.domains")}</h3>
                  <Table scrollLabel={t("completion.domains")}>
                    <THead>
                      <tr>
                        <TH>{t("completion.domain")}</TH>
                        <TH>{t("completion.before")}</TH>
                        <TH>{t("completion.after")}</TH>
                      </tr>
                    </THead>
                    <TBody>
                      {completion.domains.map((d) => (
                        <TR key={d.id}>
                          <TD>
                            <bdi className="font-mono text-xs">{d.label}</bdi> {d.title ? text(d.title) : null}
                          </TD>
                          <TD className="tabular-nums">{lvl(d.before)}</TD>
                          <TD>
                            <LevelBadge level={d.after} label={lvl(d.after)} />
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">{t("completion.controls")}</h3>
                  {completion.controls.filter((c) => c.after !== c.before).length ? (
                    <Table scrollLabel={t("completion.controls")}>
                      <THead>
                        <tr>
                          <TH>{t("completion.control")}</TH>
                          <TH>{t("completion.before")}</TH>
                          <TH>{t("completion.after")}</TH>
                          <TH>{t("completion.target")}</TH>
                        </tr>
                      </THead>
                      <TBody>
                        {completion.controls
                          .filter((c) => c.after !== c.before)
                          .map((c) => (
                            <TR key={c.id}>
                              <TD>
                                <bdi className="font-mono text-xs">{c.label}</bdi>
                              </TD>
                              <TD className="tabular-nums">{lvl(c.before)}</TD>
                              <TD>
                                <LevelBadge level={c.after} label={lvl(c.after)} />
                              </TD>
                              <TD className="tabular-nums">{c.target}</TD>
                            </TR>
                          ))}
                      </TBody>
                    </Table>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("completion.noChange")}</p>
                  )}
                </div>
              </div>
            </Section>
          ) : null}
          <p className="text-sm">
            <Link href="/simulator/cross-impact" className="text-accent hover:underline">
              {t("crossImpactLink")}
            </Link>
          </p>
        </>
      )}
    </>
  );
}
