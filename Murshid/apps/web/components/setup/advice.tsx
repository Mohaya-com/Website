import type { Advice } from "@murshid/core/onboarding";
import { SETUP_STEPS } from "@murshid/shared";
import { cn } from "@murshid/ui";
import { CircleAlert, CircleCheck, Lightbulb } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { textPicker } from "@/lib/i18n";
import { bdi } from "@/lib/rich";

const ICON = { info: Lightbulb, warning: CircleAlert, success: CircleCheck } as const;
const ICON_COLOUR = { info: "text-accent", warning: "text-warning", success: "text-success" } as const;

/** The wizard step a recommendation's link opens, for the link's accessible name. */
function stepOf(href: string): (typeof SETUP_STEPS)[number] | null {
  const segment = href.split("?")[0]!.split("/")[2];
  return (SETUP_STEPS as readonly string[]).includes(segment ?? "") ? (segment as (typeof SETUP_STEPS)[number]) : null;
}

/**
 * Recommendations worked out from the wizard's state (ADR 0031). `panel` is the card at the top of
 * a step; `inline` is the shorter list inside a domain.
 */
export async function AdviceList({ advice, id, variant = "panel" }: { advice: Advice[]; id: string; variant?: "panel" | "inline" }) {
  if (!advice.length) return null;
  const t = await getTranslations("setup.advice");
  const ts = await getTranslations("setup.stepNames");
  const text = await textPicker();
  const items = (
    <ul className="flex flex-col gap-2">
      {advice.map((a) => {
        const Icon = ICON[a.tone];
        const values = Object.fromEntries(Object.entries(a.values ?? {}).map(([k, v]) => [k, typeof v === "object" ? text(v) : v]));
        const step = a.href ? stepOf(a.href) : null;
        return (
          <li key={a.key} className="flex items-start gap-2 text-sm">
            <Icon className={cn("mt-0.5 size-4 shrink-0", ICON_COLOUR[a.tone])} aria-hidden />
            <span className="min-w-0">
              {t.rich(a.key, { ...values, bdi })}
              {a.href ? (
                <>
                  {" "}
                  <Link href={a.href} className="font-medium text-accent underline-offset-4 hover:underline">
                    {t("act")}
                    {step ? <span className="sr-only">: {ts(step)}</span> : null}
                  </Link>
                </>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
  if (variant === "inline") {
    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-muted/50 p-3" role="group" aria-labelledby={id}>
        <p id={id} className="text-xs font-semibold text-muted-foreground">
          {t("title")}
        </p>
        {items}
      </div>
    );
  }
  return (
    <aside aria-labelledby={id} className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4 shadow-card">
      <h3 id={id} className="flex items-center gap-2 text-base font-semibold">
        <Lightbulb className="size-4 shrink-0 text-accent" aria-hidden />
        {t("title")}
      </h3>
      {items}
      <p className="text-xs text-muted-foreground">{t("note")}</p>
    </aside>
  );
}
