import { useTranslation } from "react-i18next";
import { AirVent, Check, Droplets, Grid3x3, Hammer, Sprout, Wrench, Zap, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { MAIN_FLOW, type CategoryCode, type MaintenanceStatus, type Priority } from "./api";

export const CATEGORY_ICON: Record<CategoryCode, LucideIcon> = {
  plumbing: Droplets, carpentry: Hammer, electrical: Zap, tiling: Grid3x3, air_conditioning: AirVent, gardening: Sprout, other: Wrench,
};

const TONE: Record<MaintenanceStatus, "success" | "warning" | "error" | "neutral" | "info"> = {
  submitted: "warning", accepted: "info", assigned: "info", scheduled: "info", in_progress: "info", completed: "success",
  resident_confirmed: "success", closed: "neutral", cancelled: "neutral", reopened: "error", on_hold: "warning",
};

export function StatusBadge({ status }: { status: MaintenanceStatus }) {
  const { t } = useTranslation();
  return <Badge tone={TONE[status]}>{t(`maintenance.status.${status}`)}</Badge>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useTranslation();
  return priority === "urgent" ? <Badge tone="error">{t("maintenance.priorities.urgent")}</Badge> : null;
}

export function CategoryTile({ code, className }: { code: CategoryCode; className?: string }) {
  const Icon = CATEGORY_ICON[code];
  return (
    <span className={cn("grid size-11 shrink-0 place-items-center rounded-md bg-sage text-primary", className)}>
      <Icon aria-hidden="true" className="size-5" />
    </span>
  );
}

/** Progress along the main workflow. Side statuses (on hold, reopened, cancelled) keep the last reached step. */
export function ProgressSteps({ status, reached }: { status: MaintenanceStatus; reached: MaintenanceStatus[] }) {
  const { t } = useTranslation();
  const idx = MAIN_FLOW.indexOf(status);
  const last = idx >= 0 ? idx : Math.max(-1, ...reached.map((s) => MAIN_FLOW.indexOf(s)));
  return (
    <ol className="grid gap-0">
      {MAIN_FLOW.map((s, i) => {
        const done = i < last || (i === last && (status === "closed" || idx < 0));
        const current = i === last && !done;
        return (
          <li key={s} className="relative flex items-center gap-3 pb-3 last:pb-0" aria-current={current ? "step" : undefined}>
            {i < MAIN_FLOW.length - 1 ? (
              <span aria-hidden="true" className={cn("absolute start-[11px] top-6 h-[calc(100%-12px)] w-0.5", i < last ? "bg-secondary" : "bg-line")} />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "relative grid size-6 shrink-0 place-items-center rounded-full border-2",
                done ? "border-secondary bg-secondary text-white" : current ? "border-primary bg-ivory" : "border-line bg-ivory",
              )}
            >
              {done ? <Check className="size-3.5" strokeWidth={3} /> : current ? <span className="size-2 rounded-full bg-primary" /> : null}
            </span>
            <span className={cn("text-sm", current ? "font-extrabold" : done ? "font-bold" : "text-muted")}>{t(`maintenance.status.${s}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}
