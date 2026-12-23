import type { ApprovalRequestView } from "@murshid/core/approvals";
import { pickText, type Locale } from "@murshid/shared";
import { Badge, cn } from "@murshid/ui";
import { Check, Circle, CircleDot, X } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { bdi } from "@/lib/rich";

export function ApprovalSteps({ request }: { request: ApprovalRequestView }) {
  const t = useTranslations("approvals");
  const locale = useLocale() as Locale;
  const format = useFormatter();
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-wrap items-center gap-2">
        {request.steps.map((s) => {
          const Icon = s.state === "done" ? Check : s.state === "rejected" ? X : s.state === "current" ? CircleDot : Circle;
          return (
            <li
              key={s.index}
              aria-current={s.state === "current" ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                s.state === "done" && "border-success/30 bg-success-bg text-success",
                s.state === "rejected" && "border-destructive/30 bg-[#fbe3dc] text-destructive",
                s.state === "current" && "border-gold-600 bg-warning-bg text-warning",
                s.state === "waiting" && "border-border text-muted-foreground",
              )}
            >
              <Icon aria-hidden className="size-3.5" />
              {pickText(s.name, locale)}
              <span className="sr-only">: {t(`stepState.${s.state}`)}</span>
            </li>
          );
        })}
      </ol>
      {request.decisions.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {request.decisions.map((d, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2">
              <Badge variant={d.verdict === "approve" ? "success" : "destructive"}>{t(`verdict.${d.verdict}`)}</Badge>
              <span className="font-medium">{d.approverName}</span>
              <span className="text-xs text-muted-foreground">{format.dateTime(d.createdAt, { dateStyle: "medium", timeStyle: "short" })}</span>
              {d.reason ? <span>— <bdi>{d.reason}</bdi></span> : null}
              {d.sodOverrideReason ? <Badge variant="warning">{t.rich("overridden", { reason: d.sodOverrideReason, bdi })}</Badge> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
