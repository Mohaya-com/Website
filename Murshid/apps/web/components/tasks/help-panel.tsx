"use client";
import type { TaskHelpResult } from "@murshid/core/tasks";
import { pickText, type Locale } from "@murshid/shared";
import { Alert, Button, Label, Textarea } from "@murshid/ui";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { taskHelpAction } from "@/app/(app)/tasks/actions";
import { GroundingBadge } from "@/components/ai/grounding-badge";

/** In-task AI help: steps, what the evidence should show and the sources it drew on. */
export function HelpPanel({ taskId, locale }: { taskId: string; locale: Locale }) {
  const t = useTranslations("tasks.help");
  const tc = useTranslations("common");
  const id = useId();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<TaskHelpResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const text = (v: unknown) => pickText(v, locale);

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            setError(null);
            const r = await taskHelpAction(taskId, question);
            if (!r.ok) setError(r.message || tc("error"));
            else setResult(r.data);
          });
        }}
      >
        <Label htmlFor={`${id}-q`}>{t("question")}</Label>
        <Textarea id={`${id}-q`} value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={1000} dir="auto" />
        <div>
          <Button type="submit" size="sm" variant="outline" disabled={pending} aria-busy={pending || undefined}>
            {pending ? t("asking") : t("ask")}
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="flex flex-col gap-3">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {result ? (
          <div className="flex flex-col gap-3 text-sm" dir="auto">
            <div>
              <GroundingBadge grounding={result.grounding} />
            </div>
            <div>
              <h3 className="font-medium">{t("steps")}</h3>
              <ol className="mt-1 list-decimal ps-5">
                {result.help.steps.map((s, i) => (
                  <li key={i}>{text(s)}</li>
                ))}
              </ol>
            </div>
            {result.help.evidenceTips.length ? (
              <div>
                <h3 className="font-medium">{t("tips")}</h3>
                <ul className="mt-1 list-disc ps-5">
                  {result.help.evidenceTips.map((s, i) => (
                    <li key={i}>{text(s)}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {result.help.example ? (
              <div>
                <h3 className="font-medium">{t("example")}</h3>
                <p className="mt-1 whitespace-pre-line rounded-md bg-muted p-3">{text(result.help.example)}</p>
              </div>
            ) : null}
            {result.sources.length ? (
              <div>
                <h3 className="font-medium">{t("sources")}</h3>
                <ul className="mt-1 list-disc ps-5 text-muted-foreground">
                  {result.sources.map((s) => (
                    <li key={s.chunkId}>
                      {text(s.title)}
                      {s.sectionPath ? (
                        <>
                          {" · "}
                          <bdi>{s.sectionPath}</bdi>
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
