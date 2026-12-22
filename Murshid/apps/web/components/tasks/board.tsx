"use client";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { REASON_MIN_LENGTH, transitionRule, type TaskPriority, type TaskStatus } from "@murshid/shared";
import { Alert, Badge, Button, FieldHint, Label, Textarea, cn } from "@murshid/ui";
import { Dialog, DialogContent } from "@murshid/ui/dialog";
import { AlertTriangle, ChevronLeft, ChevronRight, GripVertical, Link2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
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

/**
 * Kanban board: dropping a card on a column asks the server to move the task.
 *
 * The board is never taller than the window: each column scrolls on its own under its heading, so the
 * board's sideways scrollbar stays in view. The columns share the width and keep a minimum; when they
 * don't all fit, round buttons at the board's edges show the hidden ones. A dragged card is drawn in
 * an overlay, so the column it leaves doesn't clip it.
 */
export function TaskBoard({ tasks: initial }: { tasks: BoardTask[] }) {
  const t = useTranslations("tasks");
  const router = useRouter();
  const [tasks, setTasks] = useState(initial);
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pendingMove, setPendingMove] = useState<{ task: BoardTask; to: TaskStatus } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, start] = useTransition();
  const [dragging, setDragging] = useState<BoardTask | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ back: false, forward: false });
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

  // Which edges have columns beyond them. scrollLeft runs from 0 toward negative values in RTL, so
  // measure the distance from the start either way. A ResizeObserver reports once when it starts.
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const update = () => {
      const fromStart = Math.abs(el.scrollLeft);
      setEdges({ back: fromStart > 2, forward: fromStart + el.clientWidth < el.scrollWidth - 2 });
    };
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  const scrollColumns = (towardEnd: boolean) => {
    const el = boardRef.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl";
    const step = (el.querySelector("section")?.getBoundingClientRect().width ?? 256) + 12;
    el.scrollBy({ left: (towardEnd !== rtl ? 1 : -1) * step, behavior: "smooth" });
  };

  const onDragStart = (event: DragStartEvent) => setDragging(byId(event.active.id) ?? null);

  const onDragEnd = (event: DragEndEvent) => {
    setDragging(null);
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
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t("board.hint") } }}
      >
        <div className="relative">
          <div
            ref={boardRef}
            role="region"
            aria-label={t("board.label")}
            tabIndex={0}
            // relative: the containing block for absolutely placed children, so they scroll with the board
            // instead of widening the page.
            className="relative flex max-h-[calc(100dvh-8rem)] gap-3 overflow-x-auto pb-2"
            aria-busy={busy || undefined}
          >
            {BOARD_COLUMNS.map((column) => (
              <Column key={column} status={column} label={status(column)} tasks={tasks.filter((x) => x.status === column)} />
            ))}
          </div>
          {edges.back ? (
            <EdgeButton side="start" label={t("board.back")} onClick={() => scrollColumns(false)} />
          ) : null}
          {edges.forward ? (
            <EdgeButton side="end" label={t("board.forward")} onClick={() => scrollColumns(true)} />
          ) : null}
        </div>
        <DragOverlay dropAnimation={null}>{dragging ? <CardBody task={dragging} overlay /> : null}</DragOverlay>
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

function EdgeButton({ side, label, onClick }: { side: "start" | "end"; label: string; onClick: () => void }) {
  const Icon = side === "start" ? ChevronRight : ChevronLeft;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "absolute top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-border bg-surface text-foreground shadow-card hover:bg-row-hover",
        side === "start" ? "-start-3" : "-end-3",
      )}
    >
      <Icon aria-hidden className="size-5 ltr:rotate-180" />
      <span className="sr-only">{label}</span>
    </button>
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
        "flex min-w-52 flex-1 basis-0 flex-col rounded-card border border-border bg-muted/60",
        isOver && "border-gold-800 bg-gold-50",
      )}
    >
      <h2 id={headingId} className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2.5 pb-2 text-sm font-semibold text-navy-900">
        <span>{label}</span>
        <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-normal text-muted-foreground">
          {t("board.count", { count: tasks.length })}
        </span>
      </h2>
      {/* relative: the cards' sr-only text stays inside the column's own scroll box. */}
      <ul className="relative flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {tasks.map((task) => (
          <Card key={task.id} task={task} />
        ))}
      </ul>
    </section>
  );
}

function Card({ task }: { task: BoardTask }) {
  const t = useTranslations("tasks");
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      className={cn(
        "shrink-0 rounded-md border border-border bg-surface p-2.5 text-sm shadow-sm",
        isDragging && "border-dashed opacity-40",
      )}
    >
      <CardBody
        task={task}
        handle={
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
        }
      />
    </li>
  );
}

/** A card's content; in the drag overlay it is a picture of the card, without links or a handle. */
function CardBody({ task, handle, overlay }: { task: BoardTask; handle?: ReactNode; overlay?: boolean }) {
  const t = useTranslations("tasks");
  const format = useFormatter();
  const title = (
    <>
      <span className="me-1"><bdi className="text-xs tabular-nums text-muted-foreground">{task.ref}</bdi></span>
      {task.title}
    </>
  );
  return (
    <div
      aria-hidden={overlay || undefined}
      className={cn(
        overlay && "w-64 cursor-grabbing rounded-md border border-gold-700 bg-surface p-2.5 text-sm shadow-lg ring-2 ring-gold-700",
      )}
    >
      <div className="flex items-start gap-1.5">
        {overlay ? <GripVertical aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" /> : handle}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {overlay ? (
            <span className="font-medium text-navy-900">{title}</span>
          ) : (
            <Link href={`/tasks/${task.id}`} className="font-medium text-navy-900 hover:underline">
              {title}
            </Link>
          )}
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
    </div>
  );
}
