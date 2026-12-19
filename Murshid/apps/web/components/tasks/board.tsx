"use client";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { REASON_MIN_LENGTH, transitionRule, type TaskPriority, type TaskStatus } from "@murshid/shared";
import { Alert, Badge, Button, FieldHint, Label, Textarea, cn } from "@murshid/ui";
import { Dialog, DialogContent } from "@murshid/ui/dialog";
import { AlertTriangle, GripVertical, Link2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { moveTaskAction } from "@/app/(app)/tasks/actions";
import { BOARD_COLUMNS, PRIORITY_VARIANT } from "./labels";

export interface BoardTask {
  id: string;
  ref: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string | null;
  overdue: boolean;
  escalated: boolean;
  owner: string | null;
  control: string | null;
  evidence: { required: number; approved: number };
  openPrerequisites: number;
}

/** Kanban board: dropping a card on a column asks the server to move the task. */
export function TaskBoard({ tasks: initial }: { tasks: BoardTask[] }) {
  const t = useTranslations("tasks");
  const router = useRouter();
  const [tasks, setTasks] = useState(initial);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pendingMove, setPendingMove] = useState<{ task: BoardTask; to: TaskStatus } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setTasks(initial);
  }

  const status = (s: TaskStatus) => t(`status.${s}`);
  const byId = (id: unknown) => tasks.find((x) => x.id === id);

  const move = (task: BoardTask, to: TaskStatus, why?: string) => {
    const from = task.status;
    setTasks((all) => all.map((x) => (x.id === task.id ? { ...x, status: to } : x)));
    start(async () => {
      const result = await moveTaskAction(task.id, to, why);
      if (result.ok) {
        setMessage({ tone: "success", text: t("board.moved", { task: task.ref, status: status(to) }) });
        router.refresh();
      } else {
        setTasks((all) => all.map((x) => (x.id === task.id ? { ...x, status: from } : x)));
        setMessage({ tone: "error", text: t("board.notMoved", { task: task.ref, message: result.message }) });
      }
    });
  };

  const onDragEnd = (event: DragEndEvent) => {
    const task = byId(event.active.id);
    const to = event.over?.id as TaskStatus | undefined;
    if (!task || !to || to === task.status) return;
    const rule = transitionRule(task.status, to);
    if (rule?.reason) {
      setReason("");
      setPendingMove({ task, to });
      return;
    }
    move(task, to);
  };

  const announcements: Announcements = {
    onDragStart: ({ active }) => t("board.dragStart", { task: byId(active.id)?.ref ?? "" }),
    onDragOver: ({ active, over }) =>
      over ? t("board.dragOver", { task: byId(active.id)?.ref ?? "", status: status(over.id as TaskStatus) }) : undefined,
    onDragEnd: ({ active, over }) =>
      over ? t("board.dragOver", { task: byId(active.id)?.ref ?? "", status: status(over.id as TaskStatus) }) : t("board.dragCancel"),
    onDragCancel: () => t("board.dragCancel"),
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" id="board-hint">
        {t("board.hint")}
      </p>
      <div aria-live="polite">
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>
      <DndContext
        sensors={sensors}
        onDragEnd={onDragEnd}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t("board.hint") } }}
      >
        <div
          role="region"
          aria-label={t("board.label")}
          tabIndex={0}
          // relative: the containing block for the cards' sr-only text, so it scrolls with the board
          // instead of widening the page.
          className="relative flex gap-3 overflow-x-auto pb-3"
          aria-busy={busy || undefined}
        >
          {BOARD_COLUMNS.map((column) => (
            <Column key={column} status={column} label={status(column)} tasks={tasks.filter((x) => x.status === column)} />
          ))}
        </div>
      </DndContext>
      <Dialog open={!!pendingMove} onOpenChange={(open) => !open && setPendingMove(null)}>
        {pendingMove ? (
          <DialogContent
            title={t("board.reasonTitle", { task: pendingMove.task.ref, status: status(pendingMove.to) })}
            closeLabel={t("moves.reason")}
          >
            <form
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const { task, to } = pendingMove;
                setPendingMove(null);
                move(task, to, reason);
              }}
            >
              <Label htmlFor="board-reason">{t("moves.reason")}</Label>
              <Textarea id="board-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} required />
              <FieldHint>{t("board.reasonHint")}</FieldHint>
              <div>
                <Button type="submit" variant="accent" disabled={reason.trim().length < REASON_MIN_LENGTH}>
                  {t("board.move")}
                </Button>
              </div>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </div>
  );
}

function Column({ status, label, tasks }: { status: TaskStatus; label: string; tasks: BoardTask[] }) {
  const t = useTranslations("tasks");
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const headingId = `column-${status}`;
  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      className={cn(
        "flex w-72 shrink-0 flex-col gap-2 rounded-lg border border-border bg-muted/60 p-2",
        isOver && "border-teal-600 bg-teal-50",
      )}
    >
      <h2 id={headingId} className="flex items-center justify-between px-1 text-sm font-semibold text-navy-900">
        <span>{label}</span>
        <span className="text-xs font-normal text-muted-foreground">{t("board.count", { count: tasks.length })}</span>
      </h2>
      <ul className="flex min-h-16 flex-col gap-2">
        {tasks.map((task) => (
          <Card key={task.id} task={task} />
        ))}
      </ul>
    </section>
  );
}

function Card({ task }: { task: BoardTask }) {
  const t = useTranslations("tasks");
  const format = useFormatter();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "rounded-md border border-border bg-surface p-2.5 text-sm shadow-sm",
        isDragging && "relative z-10 shadow-lg ring-2 ring-teal-500",
      )}
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          className="mt-0.5 cursor-grab rounded p-0.5 text-muted-foreground hover:bg-muted active:cursor-grabbing"
          {...listeners}
          {...attributes}
          aria-describedby="board-hint"
        >
          <GripVertical aria-hidden className="size-4" />
          <span className="sr-only">{t("board.handle", { task: task.ref })}</span>
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Link href={`/tasks/${task.id}`} className="font-medium text-navy-900 hover:underline">
            <span className="me-1"><bdi className="text-xs tabular-nums text-muted-foreground">{task.ref}</bdi></span>
            {task.title}
          </Link>
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant={PRIORITY_VARIANT[task.priority]}>{t(`priority.${task.priority}`)}</Badge>
            {task.control ? (
              <Badge variant="outline">
                <bdi className="tabular-nums">{task.control}</bdi>
              </Badge>
            ) : null}
            {task.escalated ? (
              <Badge variant="destructive">
                <AlertTriangle aria-hidden className="size-3" />
                {t("escalated")}
              </Badge>
            ) : null}
            {task.openPrerequisites ? (
              <Badge variant="muted">
                <Link2 aria-hidden className="size-3" />
                {t("waitingOn", { count: task.openPrerequisites })}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
            <span>{task.owner ?? t("unassigned")}</span>
            {task.dueDate ? (
              <span className={task.overdue ? "font-medium text-destructive" : undefined}>
                {format.dateTime(new Date(`${task.dueDate}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" })}
                {task.overdue ? ` · ${t("overdue")}` : ""}
              </span>
            ) : null}
          </div>
          {task.evidence.required ? (
            <span className="text-xs text-muted-foreground">{t("evidenceCount", task.evidence)}</span>
          ) : null}
        </div>
      </div>
    </li>
  );
}
