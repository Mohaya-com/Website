import { listTasks, type TaskRow } from "@murshid/core/tasks";
import { canInSomeScope } from "@murshid/shared";
import { Badge, Button, EmptyState, Input, PageHeader, Table, TBody, TD, TH, THead, TR, cn } from "@murshid/ui";
import { ListChecks, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { TaskBoard, type BoardTask } from "@/components/tasks/board";
import { TaskCalendar } from "@/components/tasks/calendar";
import { TaskGantt } from "@/components/tasks/gantt";
import { PRIORITY_VARIANT, TASK_SCOPES, TASK_STATUS_VARIANT, TASK_VIEWS, type TaskScope, type TaskView } from "@/components/tasks/labels";
import { requirePage } from "@/lib/context";
import { currentLocale, textPicker } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("tasks"))("title") };
}

type Search = Promise<{ view?: string; scope?: string; q?: string; overdue?: string; roadmap?: string }>;

/** Tasks one view renders; past this the page asks for a narrower search (load test, 6.5). */
const VIEW_LIMIT = 200;

function pick<T extends string>(value: string | undefined, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

export default async function TasksPage({ searchParams }: { searchParams: Search }) {
  const { ctx } = await requirePage("task:read");
  const sp = await searchParams;
  const view: TaskView = pick(sp.view, TASK_VIEWS, "board");
  const scope: TaskScope = pick(sp.scope, TASK_SCOPES, "all");
  const t = await getTranslations("tasks");
  const format = await getFormatter();
  const text = await textPicker();
  const locale = await currentLocale();
  const rows = await listTasks(ctx, {
    limit: VIEW_LIMIT + 1,
    mine: scope === "mine" || undefined,
    reviewing: scope === "reviewing" || undefined,
    q: sp.q?.trim() || undefined,
    overdue: sp.overdue === "1" || undefined,
    roadmapId: sp.roadmap && /^[0-9a-f-]{36}$/.test(sp.roadmap) ? sp.roadmap : undefined,
  });
  // A large bank has tens of thousands of tasks: the views show a page's worth and say so.
  const truncated = rows.length > VIEW_LIMIT;
  const tasks = truncated ? rows.slice(0, VIEW_LIMIT) : rows;
  const href = (changes: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = { view, scope, q: sp.q, overdue: sp.overdue, roadmap: sp.roadmap, ...changes };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "scope" && v === "all") && !(k === "view" && v === "board")) params.set(k, v);
    const qs = params.toString();
    return qs ? `/tasks?${qs}` : "/tasks";
  };
  const date = (d: string | null) => (d ? format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }) : "—");
  const canCreate = canInSomeScope(ctx.subject, "task:create");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          canCreate ? (
            <Button asChild variant="accent">
              <Link href="/tasks/new">
                <Plus aria-hidden className="size-4" />
                {t("newTask")}
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <nav aria-label={t("viewsLabel")} className="flex flex-wrap gap-1 rounded-full bg-muted p-1">
          {TASK_VIEWS.map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={v === view ? "page" : undefined}
              className={cn(
                "rounded px-3 py-1.5 text-sm font-medium",
                v === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-navy-900",
              )}
            >
              {t(`views.${v}`)}
            </Link>
          ))}
        </nav>
        <nav aria-label={t("scopeLabel")} className="flex flex-wrap gap-1">
          {TASK_SCOPES.map((s) => (
            <Link
              key={s}
              href={href({ scope: s })}
              aria-current={s === scope ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm",
                s === scope ? "border-gold-800 bg-gold-50 text-gold-900" : "border-border text-muted-foreground hover:text-navy-900",
              )}
            >
              {t(`scope.${s}`)}
            </Link>
          ))}
        </nav>
        <form className="flex flex-wrap items-center gap-2" role="search" action="/tasks">
          <input type="hidden" name="view" value={view} />
          {scope !== "all" ? <input type="hidden" name="scope" value={scope} /> : null}
          {sp.roadmap ? <input type="hidden" name="roadmap" value={sp.roadmap} /> : null}
          <label className="sr-only" htmlFor="task-search">
            {t("search")}
          </label>
          <Input id="task-search" name="q" type="search" defaultValue={sp.q ?? ""} placeholder={t("search")} className="w-48" />
          <label className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" name="overdue" value="1" defaultChecked={sp.overdue === "1"} className="size-4" />
            {t("overdueOnly")}
          </label>
          <Button type="submit" variant="outline" size="sm">
            {t("filter")}
          </Button>
        </form>
      </div>

      {truncated ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {t("truncated", { count: VIEW_LIMIT })}
        </p>
      ) : null}
      {tasks.length === 0 ? (
        <EmptyState icon={<ListChecks />} title={t("empty")} description={t("emptyHint")} />
      ) : view === "board" ? (
        <TaskBoard tasks={tasks.map((task) => boardTask(task, text))} />
      ) : view === "list" ? (
        <Table scrollLabel={t("tableLabel")}>
          <THead>
            <tr>
              <TH>{t("columns.ref")}</TH>
              <TH>{t("columns.task")}</TH>
              <TH>{t("columns.control")}</TH>
              <TH>{t("columns.owner")}</TH>
              <TH>{t("columns.status")}</TH>
              <TH>{t("columns.priority")}</TH>
              <TH>{t("columns.due")}</TH>
              <TH>{t("columns.evidence")}</TH>
            </tr>
          </THead>
          <TBody>
            {tasks.map((task) => (
              <TR key={task.id}>
                <TD className="tabular-nums">
                  <bdi>{task.ref}</bdi>
                </TD>
                <TD>
                  <Link href={`/tasks/${task.id}`} className="text-accent hover:underline">
                    {text(task.title)}
                  </Link>
                  {task.escalated ? (
                    <Badge variant="destructive" className="ms-2">
                      {t("escalated")}
                    </Badge>
                  ) : null}
                </TD>
                <TD>{task.control ? <bdi className="tabular-nums">{task.control.code}</bdi> : "—"}</TD>
                <TD>{task.owner?.name ?? <span className="text-muted-foreground">{t("unassigned")}</span>}</TD>
                <TD>
                  <Badge variant={TASK_STATUS_VARIANT[task.status]}>{t(`status.${task.status}`)}</Badge>
                </TD>
                <TD>
                  <Badge variant={PRIORITY_VARIANT[task.priority]}>{t(`priority.${task.priority}`)}</Badge>
                </TD>
                <TD className={task.overdue ? "font-medium text-destructive" : undefined}>
                  {date(task.dueDate)}
                  {task.overdue ? <span className="sr-only"> ({t("overdue")})</span> : null}
                </TD>
                <TD className="whitespace-nowrap text-sm">
                  {task.evidence.required ? t("evidenceCount", task.evidence) : "—"}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      ) : view === "gantt" ? (
        <TaskGantt tasks={tasks} locale={locale} />
      ) : (
        <TaskCalendar
          locale={locale}
          events={tasks
            .filter((task) => task.dueDate)
            .map((task) => ({
              id: task.id,
              title: `${task.ref} ${text(task.title)}`,
              date: task.dueDate!,
              url: `/tasks/${task.id}`,
              color: task.overdue ? "#a32a16" : task.status === "done" ? "#1f6b3b" : "#0b2457",
            }))}
        />
      )}
    </>
  );
}

function boardTask(task: TaskRow, text: (v: unknown) => string): BoardTask {
  return {
    id: task.id,
    ref: task.ref,
    title: text(task.title),
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    overdue: task.overdue,
    escalated: task.escalated,
    owner: task.owner?.name ?? null,
    control: task.control?.code ?? null,
    evidence: task.evidence,
    openPrerequisites: task.openPrerequisites,
  };
}

