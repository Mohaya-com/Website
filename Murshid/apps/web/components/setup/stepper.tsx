"use client";
import { cn } from "@murshid/ui";
import { Check } from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { useTranslations } from "next-intl";
import { SETUP_STEPS, type SetupStep } from "@murshid/shared";

/**
 * The wizard's steps. From md up, six numbered steps in a row that share the width; below it, the
 * current step's name and a progress bar. Steps up to the furthest one reached are links.
 */
export function SetupStepper({ reached }: { reached: SetupStep }) {
  const t = useTranslations("setup");
  const segment = useSelectedLayoutSegment();
  const current = (SETUP_STEPS as readonly string[]).includes(segment ?? "") ? (segment as SetupStep) : "frameworks";
  const currentIndex = SETUP_STEPS.indexOf(current);
  const reachedIndex = SETUP_STEPS.indexOf(reached);

  return (
    <nav aria-label={t("steps")} className="rounded-card border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-col gap-2 md:hidden">
        <p className="text-sm">
          <span className="text-muted-foreground">{t("stepOf", { current: currentIndex + 1, total: SETUP_STEPS.length })}</span>
          <span className="mx-2 text-muted-foreground" aria-hidden>
            ·
          </span>
          <span className="font-semibold">{t(`stepNames.${current}`)}</span>
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-accent" style={{ width: `${((currentIndex + 1) / SETUP_STEPS.length) * 100}%` }} />
        </div>
      </div>
      <ol className="hidden grid-cols-6 gap-2 md:grid">
        {SETUP_STEPS.map((step, i) => {
          const isCurrent = i === currentIndex;
          const done = !isCurrent && (i < currentIndex || i < reachedIndex);
          const open = i <= Math.max(reachedIndex, currentIndex);
          const body = (
            <>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  isCurrent ? "border-primary bg-primary text-primary-foreground" : done ? "border-accent bg-accent text-accent-foreground" : "border-border text-muted-foreground",
                )}
                aria-hidden
              >
                {done ? <Check className="size-3.5" /> : i + 1}
              </span>
              <span className={cn("min-w-0 truncate text-sm", isCurrent ? "font-semibold" : "text-muted-foreground")}>{t(`stepNames.${step}`)}</span>
              {done ? <span className="sr-only">({t("stepDone")})</span> : null}
            </>
          );
          return (
            <li key={step} className="min-w-0">
              {open && !isCurrent ? (
                <Link href={`/setup/${step}`} className="flex items-center gap-2 rounded-full p-1 hover:bg-muted">
                  {body}
                </Link>
              ) : (
                <span className="flex items-center gap-2 p-1" aria-current={isCurrent ? "step" : undefined}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
