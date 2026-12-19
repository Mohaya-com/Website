"use client";
import type { MoveOption } from "@murshid/core/tasks";
import { Alert, Button, FieldHint, Label, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { moveTaskAction } from "@/app/(app)/tasks/actions";

/** Status moves the user may make, with what blocks each one and a reason where one is required. */
export function MovePanel({ taskId, moves }: { taskId: string; moves: MoveOption[] }) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const needsReason = moves.some((m) => m.needsReason && m.blockers.length === 0);
  if (!moves.length) return <p className="text-sm text-muted-foreground">{t("moves.none")}</p>;

  const move = (option: MoveOption) =>
    start(async () => {
      setError(null);
      const result = await moveTaskAction(taskId, option.to, option.needsReason ? reason : undefined);
      if (!result.ok) setError(result.message || tc("error"));
      else {
        setReason("");
        router.refresh();
      }
    });

  return (
    <div className="flex flex-col gap-3">
      {needsReason ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-reason`}>{t("moves.reason")}</Label>
          <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} rows={2} />
          <FieldHint>{t("moves.reasonHint")}</FieldHint>
        </div>
      ) : null}
      <ul className="flex flex-col gap-2">
        {moves.map((option) => {
          const blocked = option.blockers.length > 0;
          const short = option.needsReason && reason.trim().length < 10;
          return (
            <li key={option.to} className="flex flex-col gap-1">
              <Button
                type="button"
                variant={option.to === "done" || option.to === "in_review" ? "accent" : "outline"}
                size="sm"
                disabled={pending || blocked || short}
                aria-describedby={blocked ? `${id}-${option.to}` : undefined}
                onClick={() => move(option)}
                className="justify-start"
              >
                {t("moves.moveTo", { status: t(`status.${option.to}`) })}
              </Button>
              {blocked ? (
                <ul id={`${id}-${option.to}`} className="ps-2 text-xs text-muted-foreground">
                  {option.blockers.map((b) => (
                    <li key={b}>{t(`moves.blocker.${b}`)}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
