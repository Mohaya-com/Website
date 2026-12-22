"use client";
import { Alert, Button, buttonVariants } from "@murshid/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action";

/**
 * Back and Next under a step. Next runs `onNext` (which saves the step) when given, otherwise
 * `reach` (which records that the next step was reached), then opens the next step.
 */
export function StepNav({
  back,
  next,
  nextLabel,
  reach,
  onNext,
  disabled,
}: {
  back?: string;
  next: string;
  nextLabel?: string;
  reach?: (step: string) => Promise<ActionResult>;
  onNext?: () => Promise<ActionResult<unknown>>;
  disabled?: boolean;
}) {
  const t = useTranslations("setup");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const nextStep = next.split("/").pop() ?? "";

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-5">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {back ? (
          <Link href={back} className={buttonVariants({ variant: "outline" })}>
            {t("back")}
          </Link>
        ) : (
          <span />
        )}
        <Button
          type="button"
          disabled={pending || disabled}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = onNext ? await onNext() : reach ? await reach(nextStep) : ({ ok: true, data: null } as const);
              if (!r.ok) {
                setError(r.message || tc("error"));
                return;
              }
              router.push(next);
            })
          }
        >
          {pending ? t("saving") : (nextLabel ?? t("next"))}
        </Button>
      </div>
    </div>
  );
}
