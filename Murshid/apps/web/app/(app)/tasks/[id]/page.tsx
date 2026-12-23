import { NotFoundError } from "@murshid/core";
import { recommendAssignment, type AssignmentRecommendation } from "@murshid/core/assignment";
import { getTask, mentionCandidates, type TaskDetail } from "@murshid/core/tasks";
import { canInSomeScope, evidenceRef } from "@murshid/shared";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { acknowledgeEscalationAction, claimTaskAction } from "@/app/(app)/tasks/actions";
import { ActionButton } from "@/components/action-button";
import { EvidenceUploadForm } from "@/components/evidence/upload-form";
import { AssignmentPanel } from "@/components/tasks/assignment-panel";
import { CommentForm } from "@/components/tasks/comment-form";
import { HelpPanel } from "@/components/tasks/help-panel";
import { EVIDENCE_STATUS_VARIANT, PRIORITY_VARIANT, TASK_STATUS_VARIANT } from "@/components/tasks/labels";
import { MovePanel } from "@/components/tasks/move-panel";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";
import { bdi } from "@/lib/rich";

async function load(id: string) {
  const page = await requirePage("task:read");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    return { ...page, task: await getTask(page.ctx, id) };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { task } = await load((await params).id);
  return { title: `${task.ref} · ${(await textPicker())(task.title)}` };
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx, task } = await load((await params).id);
  const t = await getTranslations("tasks");
  const te = await getTranslations("evidence");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const day = (d: string | null) => (d ? format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");
  const when = (d: Date) => format.dateTime(d, { dateStyle: "medium", timeStyle: "short" });
  const [rec, people]: [AssignmentRecommendation | null, Array<{ id: string; name: string }>] = await Promise.all([
    task.can.assign ? recommendAssignment(ctx, task.id) : Promise.resolve(null),
    task.can.comment ? mentionCandidates(ctx, "", 100) : Promise.resolve([]),
  ]);
  const canHelp = canInSomeScope(ctx.subject, "advisor:use");
  const missing = task.requiredEvidence.filter((r) => !r.satisfied);

  return (
    <>
      <nav aria-label={t("detail.back")} className="mb-2 text-sm">
        <Link href="/tasks" className="text-accent hover:underline">
          ← {t("detail.back")}
        </Link>
      </nav>
      <PageHeader
        title={
          <span>
            <span className="me-2"><bdi className="text-muted-foreground tabular-nums">{task.ref}</bdi></span>
            {text(task.title)}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={TASK_STATUS_VARIANT[task.status]}>{t(`status.${task.status}`)}</Badge>
            <Badge variant={PRIORITY_VARIANT[task.priority]}>{t(`priority.${task.priority}`)}</Badge>
            {task.overdue ? <Badge variant="destructive">{t("overdue")}</Badge> : null}
            {task.escalated ? <Badge variant="destructive">{t("escalated")}</Badge> : null}
            {task.control ? (
              <Link href={`/maturity/controls/${task.control.id}`} className="text-accent hover:underline">
                <bdi>
                  {task.control.frameworkCode} {task.control.code}
                </bdi>
              </Link>
            ) : null}
          </span>
        }
        actions={
          task.can.claim ? (
            <ActionButton action={claimTaskAction.bind(null, task.id)} variant="accent">
              {t("detail.claim")}
            </ActionButton>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          {task.blockedReason && task.status === "blocked" ? (
            <p role="note" className="rounded-md border border-destructive/30 bg-[#fbe3dc] px-4 py-3 text-sm text-destructive" dir="auto">
              {t.rich("detail.blockedReason", { reason: task.blockedReason, bdi })}
            </p>
          ) : null}
          {task.description ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.description")}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-line text-sm" dir="auto">
                  {text(task.description)}
                </p>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("evidence.title")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {task.requiredEvidence.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("evidence.none")}</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {task.requiredEvidence.map((item) => (
                    <li key={item.key} className="rounded-md border border-border p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{text(item.title)}</span>
                        <Badge variant={item.satisfied ? "success" : "muted"}>
                          {item.satisfied ? t("evidence.satisfied") : t("evidence.missing")}
                        </Badge>
                      </div>
                      {item.evidence.length ? (
                        <ul className="mt-2 flex flex-col gap-1 text-sm">
                          {item.evidence.map((ev) => (
                            <li key={ev.id} className="flex flex-wrap items-center gap-2">
                              <Link href={`/evidence/${ev.id}`} className="text-accent hover:underline">
                                <span className="me-1"><bdi className="tabular-nums">{evidenceRef(ev.number)}</bdi></span>
                                <bdi>{ev.title}</bdi>
                              </Link>
                              <span className="text-xs text-muted-foreground">{te("version", { version: ev.version })}</span>
                              <Badge variant={EVIDENCE_STATUS_VARIANT[ev.status]}>{te(`status.${ev.status}`)}</Badge>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">{t("evidence.noneUploaded")}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {task.otherEvidence.length ? (
                <div className="text-sm">
                  <h3 className="font-medium">{t("evidence.other")}</h3>
                  <ul className="mt-1 flex flex-col gap-1">
                    {task.otherEvidence.map((ev) => (
                      <li key={ev.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/evidence/${ev.id}`} className="text-accent hover:underline">
                          <span className="me-1"><bdi className="tabular-nums">{evidenceRef(ev.number)}</bdi></span>
                          <bdi>{ev.title}</bdi>
                        </Link>
                        <Badge variant={EVIDENCE_STATUS_VARIANT[ev.status]}>{te(`status.${ev.status}`)}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {task.can.submitEvidence ? (
                <details className="rounded-md border border-border p-3" open={missing.length > 0 && task.status === "in_progress"}>
                  <summary className="cursor-pointer font-medium">{te("upload.title")}</summary>
                  <div className="mt-3">
                    <EvidenceUploadForm
                      taskId={task.id}
                      requiredItems={task.requiredEvidence.map((r) => ({ key: r.key, title: text(r.title) }))}
                      defaultKey={missing[0]?.key}
                    />
                  </div>
                </details>
              ) : null}
            </CardContent>
          </Card>

          {canHelp ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("help.title")}</CardTitle>
                <CardDescription>{t("help.subtitle")}</CardDescription>
              </CardHeader>
              <CardContent>
                <HelpPanel taskId={task.id} locale={locale} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("dependencies.title")}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              {task.prerequisites.length === 0 && task.dependents.length === 0 ? (
                <p className="text-muted-foreground">{t("dependencies.none")}</p>
              ) : (
                (
                  [
                    ["prerequisites", task.prerequisites],
                    ["dependents", task.dependents],
                  ] as const
                ).map(([key, list]) =>
                  list.length ? (
                    <div key={key}>
                      <h3 className="font-medium">{t(`dependencies.${key}`)}</h3>
                      <ul className="mt-1 flex flex-col gap-1">
                        {list.map((d) => (
                          <li key={d.id} className="flex flex-wrap items-center gap-2">
                            <Link href={`/tasks/${d.id}`} className="text-accent hover:underline">
                              <span className="me-1"><bdi className="tabular-nums">{d.ref}</bdi></span>
                              {text(d.title)}
                            </Link>
                            <Badge variant={TASK_STATUS_VARIANT[d.status]}>{t(`status.${d.status}`)}</Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("comments.title")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {task.comments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("comments.empty")}</p>
              ) : (
                <ol className="flex flex-col gap-3">
                  {task.comments.map((c) => (
                    <li key={c.id} className="rounded-md bg-muted/50 p-3 text-sm">
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">{c.author.name}</span> · {when(c.createdAt)}
                      </p>
                      <p className="mt-1 whitespace-pre-line" dir="auto">
                        {c.body}
                      </p>
                      {c.mentions.length ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("comments.mentioned", { names: c.mentions.map((m) => m.name).join("، ") })}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
              {task.can.comment ? <CommentForm taskId={task.id} people={people.filter((p) => p.id !== ctx.membershipId)} /> : null}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t("moves.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <MovePanel taskId={task.id} moves={task.moves} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.details")}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">{t("columns.owner")}</dt>
                <dd>{task.owner?.name ?? t("unassigned")}</dd>
                <dt className="text-muted-foreground">{t("columns.reviewer")}</dt>
                <dd>{task.reviewer?.name ?? t("unassigned")}</dd>
                {task.group ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.group")}</dt>
                    <dd>{text(task.group.name)}</dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">{t("detail.startDate")}</dt>
                <dd>{day(task.startDate)}</dd>
                <dt className="text-muted-foreground">{t("detail.dueDate")}</dt>
                <dd className={task.overdue ? "font-medium text-destructive" : undefined}>{day(task.dueDate)}</dd>
                {task.estimateHours ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.estimate")}</dt>
                    <dd>{t("detail.hours", { count: task.estimateHours })}</dd>
                  </>
                ) : null}
                {task.targetLevel !== null ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.targetLevel")}</dt>
                    <dd>{task.targetLevel}</dd>
                  </>
                ) : null}
                {task.roadmap ? (
                  <>
                    <dt className="text-muted-foreground">{t("detail.roadmap")}</dt>
                    <dd>
                      <Link href={`/roadmaps/${task.roadmap.id}`} className="text-accent hover:underline">
                        {t("detail.openRoadmap")}
                      </Link>
                    </dd>
                  </>
                ) : null}
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">
                {task.createdBy ? t("detail.createdBy", { name: task.createdBy.name, date: when(task.createdAt) }) : null}
                {task.completedAt ? (
                  <>
                    <br />
                    {t("detail.completedAt", { date: when(task.completedAt) })}
                  </>
                ) : null}
              </p>
            </CardContent>
          </Card>

          {rec ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("assignment.title")}</CardTitle>
                <CardDescription>{t("assignment.subtitle")}</CardDescription>
              </CardHeader>
              <CardContent>
                <AssignmentPanel rec={rec} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("escalations.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <Escalations task={task} when={when} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("raci.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              {task.raci.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("raci.none")}</p>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  {(["R", "A", "C", "I"] as const).map((role) => {
                    const names = task.raci.filter((r) => r.role === role).map((r) => r.name);
                    return names.length ? (
                      <div key={role} className="contents">
                        <dt className="text-muted-foreground">{t(`raci.${role}`)}</dt>
                        <dd>{names.join("، ")}</dd>
                      </div>
                    ) : null;
                  })}
                </dl>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("reminders.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              {task.reminders.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("reminders.none")}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {task.reminders.map((r) => (
                    <li key={r.id}>
                      {t("reminders.before", { days: r.offsetDays })}
                      {" · "}
                      <span className="text-muted-foreground">
                        {r.sentAt ? t("reminders.sent", { date: when(r.sentAt) }) : t("reminders.scheduled", { date: when(r.scheduledFor) })}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("decisions.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              {task.decisions.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("decisions.none")}</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {task.decisions.map((d) => (
                    <li key={d.id}>
                      <span className="font-medium">{t(`decisions.${d.kind}`)}: </span>
                      {!d.overridden
                        ? t("decisions.accepted", { name: d.chosen.name })
                        : d.recommended
                          ? t.rich("decisions.overridden", { name: d.chosen.name, recommended: d.recommended.name, reason: d.reason ?? "", bdi })
                          : t.rich("decisions.overriddenNoRec", { name: d.chosen.name, reason: d.reason ?? "", bdi })}
                      <span className="block text-xs text-muted-foreground">{t("decisions.by", { name: d.decidedBy.name, date: when(d.createdAt) })}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

async function Escalations({ task, when }: { task: TaskDetail; when: (d: Date) => string }) {
  const t = await getTranslations("tasks.escalations");
  if (task.escalations.length === 0) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <ol className="flex flex-col gap-3 text-sm">
      {task.escalations.map((e) => (
        <li key={e.id} className="border-s-2 border-destructive ps-3">
          <p className="font-medium">{t("step", { step: e.stepIndex + 1, days: e.daysOverdue })}</p>
          <p className="text-muted-foreground">{t("sentTo", { names: e.recipients.map((r) => r.name).join("، ") || "—", date: when(e.triggeredAt) })}</p>
          {e.acknowledgedAt ? (
            <p className="text-muted-foreground">{t("acknowledged", { name: e.acknowledgedBy?.name ?? "—", date: when(e.acknowledgedAt) })}</p>
          ) : e.canAcknowledge ? (
            <div className="mt-1">
              <ActionButton action={acknowledgeEscalationAction.bind(null, e.id)} size="sm" variant="outline">
                {t("acknowledge")}
              </ActionButton>
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
