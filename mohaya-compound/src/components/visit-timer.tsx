import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";
import { durationMinutes, formatDuration } from "@/lib/datetime";
import { timerState } from "@/lib/visit-timer";
import { useLanguage } from "@/hooks/use-language";
import { cn } from "@/lib/utils";

export function VisitTimer({ since, now, warning, escalation }: { since: string; now: number; warning: number; escalation: number }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const minutes = durationMinutes(since, now);
  const state = timerState(minutes, { warningMinutes: warning, escalationMinutes: escalation });
  return (
    <span
      className={cn(
        "num inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold",
        state === "normal" && "bg-[#dcefe8] text-[#0f6450]",
        state === "approaching" && "bg-warning-soft text-[#7a5416]",
        state === "overdue" && "bg-error-soft text-[#9b2f29]",
      )}
    >
      <Clock aria-hidden="true" className="size-3.5" />
      {formatDuration(minutes, lang)}
      <span className="sr-only"> — {t(`status.${state}`)}</span>
    </span>
  );
}
