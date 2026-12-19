import type { TaskRow } from "@murshid/core/tasks";
import { addDays, daysBetween, direction, type Locale } from "@murshid/shared";
import { Badge } from "@murshid/ui";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { textPicker } from "@/lib/i18n";
import { STATUS_FILL, TASK_STATUS_VARIANT } from "./labels";

const ROW = 36;
const HEADER = 40;
const BAR = 18;

/**
 * Timeline view (server-rendered SVG). Time runs with the reading direction: right to left in
 * Arabic. The task list beside the chart carries the links and the full text for screen readers;
 * the chart itself is a picture of the same information.
 */
export async function TaskGantt({ tasks, locale }: { tasks: TaskRow[]; locale: Locale }) {
  const t = await getTranslations("tasks");
  const format = await getFormatter();
  const text = await textPicker();
  const rtl = direction(locale) === "rtl";
  const dated = tasks
    .filter((task) => task.dueDate)
    .map((task) => ({ task, start: task.startDate && task.startDate <= task.dueDate! ? task.startDate : task.dueDate!, due: task.dueDate! }))
    .sort((a, b) => a.start.localeCompare(b.start) || a.due.localeCompare(b.due) || a.task.number - b.task.number);
  const undated = tasks.length - dated.length;
  if (!dated.length) return <p className="text-sm text-muted-foreground">{t("gantt.noDates", { count: undated })}</p>;

  const today = new Date().toISOString().slice(0, 10);
  const first = addDays(dated.reduce((m, d) => (d.start < m ? d.start : m), dated[0]!.start), -3);
  const last = addDays(dated.reduce((m, d) => (d.due > m ? d.due : m), dated[0]!.due), 3);
  const days = daysBetween(first, last) + 1;
  const width = Math.max(720, Math.min(days * 10, 2600));
  const dayW = width / days;
  const height = HEADER + dated.length * ROW;
  const x = (date: string) => {
    const offset = daysBetween(first, date) * dayW;
    return rtl ? width - offset : offset;
  };
  const span = (start: string, due: string) => {
    const a = x(start);
    const b = x(addDays(due, 1));
    return { left: Math.min(a, b), width: Math.max(Math.abs(b - a), 4) };
  };
  const rowOf = new Map(dated.map((d, i) => [d.task.id, i]));
  const date = (d: string) => format.dateTime(new Date(`${d}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });

  // Month boundaries for the header.
  const months: string[] = [];
  for (let d = `${first.slice(0, 7)}-01`; d <= last; d = addDays(`${d.slice(0, 7)}-28`, 4).slice(0, 7) + "-01") {
    if (d >= first) months.push(d);
  }

  const arrows = dated.flatMap(({ task }, i) =>
    task.dependsOnIds
      .filter((id) => rowOf.has(id))
      .map((id) => {
        const from = dated[rowOf.get(id)!]!;
        const fromX = x(addDays(from.due, 1));
        const fromY = HEADER + rowOf.get(id)! * ROW + ROW / 2;
        const toX = x(dated[i]!.start);
        const toY = HEADER + i * ROW + ROW / 2;
        const bend = rtl ? fromX - 8 : fromX + 8;
        return { key: `${id}-${task.id}`, d: `M ${fromX} ${fromY} H ${bend} V ${toY} H ${toX}` };
      }),
  );

  return (
    <div className="flex flex-col gap-2">
      <p className="sr-only">{t("gantt.label", { count: dated.length, from: date(first), to: date(last) })}</p>
      <div className="flex overflow-hidden rounded-lg border border-border bg-surface">
        <ol className="w-64 shrink-0 border-e border-border" style={{ paddingTop: HEADER }}>
          {dated.map(({ task, start, due }) => (
            <li key={task.id} className="flex items-center gap-2 truncate border-t border-border px-3 text-sm" style={{ height: ROW }}>
              <Link href={`/tasks/${task.id}`} className="truncate text-accent hover:underline">
                <span className="me-1"><bdi className="text-xs tabular-nums text-muted-foreground">{task.ref}</bdi></span>
                {text(task.title)}
              </Link>
              <span className="sr-only">
                {t("gantt.bar", { task: task.ref, start: date(start), due: date(due), status: t(`status.${task.status}`) })}
              </span>
              {task.overdue ? (
                <Badge variant={TASK_STATUS_VARIANT.blocked} className="shrink-0">
                  {t("overdue")}
                </Badge>
              ) : null}
            </li>
          ))}
        </ol>
        <div role="region" aria-label={t("views.gantt")} tabIndex={0} className="relative overflow-x-auto">
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" focusable="false" className="block">
            <defs>
              <marker id="gantt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 8 4 L 0 8 z" fill="#4a5a70" />
              </marker>
            </defs>
            {dated.map((_, i) => (
              <rect key={i} x={0} y={HEADER + i * ROW} width={width} height={ROW} fill={i % 2 ? "#f7f9fc" : "#ffffff"} />
            ))}
            {months.map((m) => (
              <g key={m}>
                <line x1={x(m)} x2={x(m)} y1={0} y2={height} stroke="#d5dde8" />
                <text
                  x={rtl ? x(m) - 6 : x(m) + 6}
                  y={24}
                  fontSize={12}
                  fill="#4a5a70"
                  textAnchor="start"
                  direction={rtl ? "rtl" : "ltr"}
                >
                  {format.dateTime(new Date(`${m}T00:00:00Z`), { month: "short", year: "numeric", timeZone: "UTC" })}
                </text>
              </g>
            ))}
            {today >= first && today <= last ? (
              <g>
                <line x1={x(today)} x2={x(today)} y1={HEADER - 6} y2={height} stroke="#b42318" strokeDasharray="4 3" />
                <text x={x(today)} y={HEADER - 8} fontSize={11} fill="#b42318" textAnchor="middle">
                  {t("gantt.today")}
                </text>
              </g>
            ) : null}
            {arrows.map((a) => (
              <path key={a.key} d={a.d} fill="none" stroke="#4a5a70" strokeWidth={1.2} markerEnd="url(#gantt-arrow)" />
            ))}
            {dated.map(({ task, start, due }, i) => {
              const s = span(start, due);
              return (
                <rect
                  key={task.id}
                  x={s.left}
                  y={HEADER + i * ROW + (ROW - BAR) / 2}
                  width={s.width}
                  height={BAR}
                  rx={4}
                  fill={STATUS_FILL[task.status]}
                  stroke={task.overdue ? "#b42318" : "none"}
                  strokeWidth={task.overdue ? 2 : 0}
                />
              );
            })}
          </svg>
        </div>
      </div>
      <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground" aria-hidden="true">
        {(["todo", "in_progress", "blocked", "in_review", "done"] as const).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ background: STATUS_FILL[s] }} />
            {t(`status.${s}`)}
          </li>
        ))}
      </ul>
      {undated ? <p className="text-sm text-muted-foreground">{t("gantt.noDates", { count: undated })}</p> : null}
    </div>
  );
}
