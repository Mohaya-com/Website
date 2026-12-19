import { hasPermission } from "@murshid/core";
import { approvalInboxCount } from "@murshid/core/approvals";
import { listEvidence } from "@murshid/core/evidence";
import { listTasks, type TaskRow } from "@murshid/core/tasks";
import { addDays, localDate } from "@murshid/shared";
import { Badge, Button, EmptyState, PageHeader } from "@murshid/ui";
import { Inbox } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { moveTaskAction } from "@/app/(app)/tasks/actions";
import { ActionButton } from "@/components/action-button";
import { EVIDENCE_STATUS_VARIANT, TASK_STATUS_VARIANT } from "@/components/tasks/labels";
import { requirePage } from "@/lib/context";
import { textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("myWork"))("title") };
}

/** Mobile-first list of the signed-in person's work: their tasks by due date, reviews, approvals. */
export default async function MyWorkPage() {
  const { ctx } = await requirePage("task:read");
  const t = await getTranslations("myWork");
  const tt = await getTranslations("tasks");
  const te = await getTranslations("evidence");
  const format = await getFormatter();
  const text = await textPicker();
  const today = localDate(new Date(), ctx.settings.timeZone);
  const weekEnd = addDays(today, 7);
  const [mine, reviewing, evidence, approvals] = await Promise.all([
    listTasks(ctx, { mine: true, open: true, limit: 200 }),
    listTasks(ctx, { reviewing: true, status: ["in_review"], limit: 50 }),
    hasPermission(ctx, "evidence:read")
      ? listEvidence(ctx, { queue: "review", limit: 50 })
      : Promise.resolve([]),
    approvalInboxCount(ctx),
  ]);
  const groups: Array<[string, TaskRow[]]> = [
    ["overdue", mine.filter((task) => task.overdue)],
    ["thisWeek", mine.filter((task) => !task.overdue && task.dueDate && task.dueDate <= weekEnd)],
    ["later", mine.filter((task) => !task.overdue && task.dueDate && task.dueDate > weekEnd)],
    ["noDate", mine.filter((task) => !task.dueDate)],
  ];
  const day = (d: string) =>
    format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });
  const nothing = mine.length === 0 && reviewing.length === 0 && evidence.length === 0;

  // The quick action on a card: start work, or hand it in for review. Both need the
  // prerequisites done; anything else (blocking, reasons) happens on the task's page.
  const quickAction = (task: TaskRow): "start" | "handIn" | null => {
    if (task.openPrerequisites) return null;
    if (task.status === "todo") return "start";
    if (task.status === "in_progress") return "handIn";
    return null;
  };
  const card = (task: TaskRow, actions = true) => {
    const action = actions ? quickAction(task) : null;
    return (
      <li key={task.id} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
        <Link href={`/tasks/${task.id}`} className="font-medium text-navy-900 hover:underline">
          <span className="me-1.5"><bdi className="text-xs tabular-nums text-muted-foreground">{task.ref}</bdi></span>
          {text(task.title)}
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={TASK_STATUS_VARIANT[task.status]}>{tt(`status.${task.status}`)}</Badge>
          {task.dueDate ? (
            <span className={task.overdue ? "font-medium text-destructive" : "text-muted-foreground"}>
              {t("due", { date: day(task.dueDate) })}
            </span>
          ) : null}
          {task.evidence.required ? (
            <span className="text-muted-foreground">{tt("evidenceCount", task.evidence)}</span>
          ) : null}
          {task.openPrerequisites ? (
            <span className="text-muted-foreground">
              {tt("waitingOn", { count: task.openPrerequisites })}
            </span>
          ) : null}
        </div>
        {action === "start" ? (
          <ActionButton
            action={moveTaskAction.bind(null, task.id, "in_progress", undefined)}
            size="sm"
            variant="outline"
            className="self-start"
          >
            {t("start")}
            <span className="sr-only"> {task.ref}</span>
          </ActionButton>
        ) : action === "handIn" ? (
          <ActionButton
            action={moveTaskAction.bind(null, task.id, "in_review", undefined)}
            size="sm"
            variant="outline"
            className="self-start"
          >
            {t("handIn")}
            <span className="sr-only"> {task.ref}</span>
          </ActionButton>
        ) : null}
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={t("title")} description={t("subtitle")} />
      {approvals > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-warning-bg px-4 py-3 text-sm">
          <span>{t("approvals", { count: approvals })}</span>
          <Button asChild size="sm" variant="outline">
            <Link href="/approvals">{t("openApprovals")}</Link>
          </Button>
        </div>
      ) : null}
      {nothing ? <EmptyState icon={<Inbox />} title={t("nothing")} /> : null}
      {groups.map(([key, list]) =>
        list.length ? (
          <section key={key} aria-labelledby={`mw-${key}`} className="mb-6">
            <h2 id={`mw-${key}`} className="mb-2 text-base font-semibold">
              {t(key)} <span className="text-sm font-normal text-muted-foreground">({list.length})</span>
            </h2>
            <ul className="flex flex-col gap-2">{list.map((task) => card(task))}</ul>
          </section>
        ) : null,
      )}
      {reviewing.length ? (
        <section aria-labelledby="mw-reviews" className="mb-6">
          <h2 id="mw-reviews" className="mb-2 text-base font-semibold">
            {t("reviews")}{" "}
            <span className="text-sm font-normal text-muted-foreground">({reviewing.length})</span>
          </h2>
          <ul className="flex flex-col gap-2">{reviewing.map((task) => card(task, false))}</ul>
        </section>
      ) : null}
      {evidence.length ? (
        <section aria-labelledby="mw-evidence" className="mb-6">
          <h2 id="mw-evidence" className="mb-2 text-base font-semibold">
            {t("evidenceReviews")}{" "}
            <span className="text-sm font-normal text-muted-foreground">({evidence.length})</span>
          </h2>
          <ul className="flex flex-col gap-2">
            {evidence.map((e) => (
              <li key={e.id} className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3">
                <Link href={`/evidence/${e.id}`} className="font-medium text-navy-900 hover:underline">
                  <span className="me-1.5"><bdi className="text-xs tabular-nums text-muted-foreground">{e.ref}</bdi></span>
                  <bdi>{e.title}</bdi>
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={EVIDENCE_STATUS_VARIANT[e.status]}>{te(`status.${e.status}`)}</Badge>
                  {e.submittedBy ? <span>{e.submittedBy}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
