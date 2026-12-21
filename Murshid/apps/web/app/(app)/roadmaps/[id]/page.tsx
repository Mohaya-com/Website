import { NotFoundError } from "@murshid/core";
import { canInSomeScope } from "@murshid/shared";
import { getRoadmap, type RoadmapView } from "@murshid/core/planning";
import { Alert, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader, Stat, Table, TBody, TD, TH, THead, TR } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { deleteQuickWinAction, deleteRoadmapItemAction, submitRoadmapAction, withdrawRoadmapAction } from "@/app/(app)/roadmaps/actions";
import { ActionButton } from "@/components/action-button";
import { ApprovalSteps } from "@/components/approvals/steps";
import { LevelBadge } from "@/components/level-badge";
import { GenerateTasks } from "@/components/roadmaps/generate-tasks";
import { ItemEditor } from "@/components/roadmaps/item-editor";
import { APPROVAL_STATUS_VARIANT, ROADMAP_STATUS_VARIANT } from "@/components/roadmaps/labels";
import { QuickWinEffort } from "@/components/roadmaps/quick-win-effort";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

async function load(id: string): Promise<{ r: RoadmapView } & Awaited<ReturnType<typeof requirePage>>> {
  const page = await requirePage("roadmap:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return { ...page, r: await getRoadmap(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { r } = await load((await params).id);
  return { title: `${(await textPicker())(r.goal.statement)} · v${r.version}` };
}

const DAY = 86_400_000;

export default async function RoadmapPage({ params }: { params: Promise<{ id: string }> }) {
  const { r, ctx } = await load((await params).id);
  const t = await getTranslations("roadmaps");
  const canGenerate = (r.status === "approved" || r.status === "active") && canInSomeScope(ctx.subject, "task:create");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const text = await textPicker();
  const date = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeZone: "UTC" });
  const start = r.phases[0]?.startDate.getTime() ?? 0;
  const end = r.phases.at(-1)?.endDate.getTime() ?? start + DAY;
  const span = Math.max(DAY, end - start + DAY);
  const pos = (d: Date) => ((d.getTime() - start) / span) * 100;
  const controls = (list: Array<{ code: string }>) => list.map((c) => c.code).join("، ");
  const quadrantOrder = ["quick_win", "major_project", "fill_in", "thankless"] as const;

  return (
    <>
      <nav aria-label={tc("back")} className="mb-2 text-sm">
        <Link href="/roadmaps" className="text-accent hover:underline">
          ← {t("title")}
        </Link>
      </nav>
      <PageHeader
        title={text(r.goal.statement)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{t("version", { version: r.version })}</span>
            <Badge variant={ROADMAP_STATUS_VARIANT[r.status]}>{t(`status.${r.status}`)}</Badge>
            {r.aiGenerated ? <Badge variant="muted">{t("aiDraft")}</Badge> : null}
            <span>{t("goalTarget", { level: r.goal.targetLevel, deadline: date(r.goal.deadline) })}</span>
          </span>
        }
        actions={
          <>
            {r.canSubmit ? (
              <ActionButton action={submitRoadmapAction.bind(null, r.id)} variant="accent">
                {t("submit")}
              </ActionButton>
            ) : null}
            {r.canWithdraw ? (
              <ActionButton action={withdrawRoadmapAction.bind(null, r.id)} variant="outline" confirmText={t("withdrawConfirm")}>
                {t("withdraw")}
              </ActionButton>
            ) : null}
          </>
        }
      />

      {canGenerate ? (
        <div className="mb-6">
          <GenerateTasks roadmapId={r.id} />
        </div>
      ) : null}

      {r.approval ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {t("approval")}
              <Badge variant={APPROVAL_STATUS_VARIANT[r.approval.status]}>{t(`approvalStatus.${r.approval.status}`)}</Badge>
            </CardTitle>
            <CardDescription>{t("requestedBy", { name: r.approval.requestedByName, date: date(r.approval.createdAt) })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <ApprovalSteps request={r.approval} />
            {r.approval.canDecide ? (
              <Button asChild variant="accent" className="self-start">
                <Link href="/approvals">{t("goDecide")}</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="mb-6 grid gap-4 lg:grid-cols-[1fr_18rem]">
        {r.summary ? (
          <Card>
            <CardHeader>
              <CardTitle>{t("summary")}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="leading-relaxed">{text(r.summary)}</p>
            </CardContent>
          </Card>
        ) : (
          <div />
        )}
        <Card>
          <CardContent className="grid grid-cols-2 gap-4 pt-6">
            <Stat label={t("items")} value={format.number(r.totals.items)} />
            <Stat label={t("effort")} value={format.number(r.totals.effortDays)} hint={t("personDays")} />
          </CardContent>
        </Card>
      </div>

      {r.uncovered.length ? (
        <Alert tone="warning" className="mb-6">
          {t("uncovered", { controls: controls(r.uncovered) })}
        </Alert>
      ) : null}

      <section aria-labelledby="timeline" className="mb-6 rounded-lg border border-border bg-surface p-4">
        <h2 id="timeline" className="mb-3 font-semibold text-navy-900">
          {t("timeline")}
        </h2>
        <ol className="flex flex-col gap-2">
          {r.phases.map((p, i) => (
            <li key={p.id} className="flex flex-col gap-1">
              <span className="text-sm font-medium">
                {i + 1}. {text(p.name)}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {date(p.startDate)} – {date(p.endDate)}
                </span>
              </span>
              <div className="relative h-3 rounded-full bg-muted" aria-hidden>
                <div
                  className="absolute inset-y-0 rounded-full bg-gold-700"
                  style={{ insetInlineStart: `${pos(p.startDate)}%`, width: `${Math.max(2, pos(p.endDate) - pos(p.startDate) + (DAY / span) * 100)}%` }}
                />
                {p.milestones.map((m) => (
                  <span
                    key={m.id}
                    className="absolute top-1/2 size-3 -translate-y-1/2 rotate-45 border-2 border-surface bg-navy-900"
                    style={{ insetInlineStart: `calc(${pos(m.dueDate)}% - 0.375rem)` }}
                  />
                ))}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="mb-8 flex flex-col gap-6">
        {r.phases.map((p, i) => (
          <section key={p.id} aria-labelledby={`phase-${p.id}`} className="flex flex-col gap-3">
            <h2 id={`phase-${p.id}`} className="text-lg font-semibold text-navy-900">
              {t("phase", { n: i + 1 })}: {text(p.name)}
            </h2>
            {p.gateCriteria.length ? (
              <p className="text-sm">
                <strong>{t("gate")}: </strong>
                {p.gateCriteria.map((g) => text(g)).join(" · ")}
              </p>
            ) : null}
            {p.milestones.map((m) => (
              <div key={m.id} className="flex flex-col gap-2">
                <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <span aria-hidden className="inline-block size-2.5 rotate-45 bg-navy-900" />
                  {text(m.title)}
                  <span className="font-normal text-muted-foreground">{t("due", { date: date(m.dueDate) })}</span>
                </h3>
                {m.targetLevels.length ? (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">
                      {t("milestoneTargets", { count: m.targetLevels.length })}
                    </summary>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {m.targetLevels.map((x) => (
                        <li key={x.code} className="flex items-center gap-1 rounded-sm border border-border px-1.5 py-0.5 text-xs">
                          <bdi className="font-mono">{x.code}</bdi>
                          <LevelBadge level={x.level} label={`L${x.level}`} className="min-w-0 px-1 py-0" />
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {m.items.length ? (
                  <Table scrollLabel={text(m.title)}>
                    <THead>
                      <tr>
                        <TH>{t("item")}</TH>
                        <TH>{t("controls")}</TH>
                        <TH>{t("targetLevel")}</TH>
                        <TH>{t("effortDays")}</TH>
                        <TH>{t("dependsOn")}</TH>
                        <TH>{t("evidence")}</TH>
                        {r.canEdit ? <TH>{tc("actions")}</TH> : null}
                      </tr>
                    </THead>
                    <TBody>
                      {m.items.map((it) => (
                        <TR key={it.id}>
                          <TD>
                            <p className="font-medium">{text(it.title)}</p>
                            {it.description ? <p className="text-xs text-muted-foreground">{text(it.description)}</p> : null}
                          </TD>
                          <TD>
                            <code className="text-xs">{controls(it.controls)}</code>
                          </TD>
                          <TD className="tabular-nums">{it.targetLevel}</TD>
                          <TD className="tabular-nums">{format.number(it.effortDays)}</TD>
                          <TD className="text-xs">{it.dependsOn.map((d) => text(d.title)).join(" · ") || "—"}</TD>
                          <TD className="text-xs">{it.requiredEvidence.map((e) => text(e)).join(" · ") || "—"}</TD>
                          {r.canEdit ? (
                            <TD>
                              <div className="flex flex-wrap gap-1">
                                <ItemEditor item={it} />
                                <ActionButton
                                  action={deleteRoadmapItemAction.bind(null, it.id)}
                                  variant="ghost"
                                  size="sm"
                                  confirmText={t("deleteConfirm")}
                                >
                                  {t("delete")}
                                  <span className="sr-only">: {text(it.title)}</span>
                                </ActionButton>
                              </div>
                            </TD>
                          ) : null}
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                ) : null}
              </div>
            ))}
          </section>
        ))}
      </div>

      <section aria-labelledby="quick-wins" className="flex flex-col gap-4">
        <div>
          <h2 id="quick-wins" className="text-lg font-semibold text-navy-900">
            {t("quickWins")}
          </h2>
          <p className="text-sm text-muted-foreground">{t("quickWinsHint")}</p>
        </div>
        {r.quickWins.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noQuickWins")}</p>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2" role="list" aria-label={t("matrix")}>
              {quadrantOrder.map((q) => (
                <div
                  key={q}
                  role="listitem"
                  className={`flex min-h-28 flex-col gap-2 rounded-lg border p-3 ${q === "quick_win" ? "border-gold-700 bg-gold-50" : "border-border bg-surface"}`}
                >
                  <h3 className="text-sm font-semibold">{t(`quadrant.${q}`)}</h3>
                  <p className="text-xs text-muted-foreground">{t(`quadrantHint.${q}`)}</p>
                  <ul className="flex flex-wrap gap-1">
                    {r.quickWins
                      .filter((w) => w.quadrant === q)
                      .map((w) => (
                        <li key={w.id}>
                          <Badge variant={q === "quick_win" ? "accent" : "outline"}>{text(w.title)}</Badge>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
            <Table scrollLabel={t("quickWins")}>
              <THead>
                <tr>
                  <TH>{t("quickWin")}</TH>
                  <TH>{t("controls")}</TH>
                  <TH>{t("impact")}</TH>
                  <TH>{t("effortDays")}</TH>
                  <TH>{t("score")}</TH>
                  {r.canEdit ? <TH>{tc("actions")}</TH> : null}
                </tr>
              </THead>
              <TBody>
                {r.quickWins.map((w) => (
                  <TR key={w.id}>
                    <TD>
                      <p className="font-medium">{text(w.title)}</p>
                      {w.description ? <p className="text-xs text-muted-foreground">{text(w.description)}</p> : null}
                    </TD>
                    <TD>
                      <code className="text-xs">{controls(w.controls)}</code>
                    </TD>
                    <TD className="tabular-nums">{t("levels", { count: w.impact })}</TD>
                    <TD className="tabular-nums">
                      {r.canEdit ? <QuickWinEffort id={w.id} effort={w.effort} label={text(w.title)} /> : format.number(w.effort)}
                    </TD>
                    <TD className="tabular-nums">{format.number(w.score, { maximumFractionDigits: 2 })}</TD>
                    {r.canEdit ? (
                      <TD>
                        <ActionButton action={deleteQuickWinAction.bind(null, w.id)} variant="ghost" size="sm" confirmText={t("deleteConfirm")}>
                          {t("delete")}
                          <span className="sr-only">: {text(w.title)}</span>
                        </ActionButton>
                      </TD>
                    ) : null}
                  </TR>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </section>
    </>
  );
}
