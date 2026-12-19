"use client";
import type { QuestionView } from "@murshid/core/assessment";
import { pickText, type Locale } from "@murshid/shared";
import { Alert, Badge, Button, Input } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { saveAnswersAction } from "@/app/(app)/assessments/actions";

const CHOICES = { yes_no: ["yes", "no", "unknown"], yes_partial_no: ["yes", "partial", "no", "unknown"] } as const;

export function QuestionsForm({
  controlAssessmentId,
  questions,
  editable,
}: {
  controlAssessmentId: string;
  questions: QuestionView[];
  editable: boolean;
}) {
  const t = useTranslations("assessments");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [answers, setAnswers] = useState(() => Object.fromEntries(questions.map((q) => [q.key, { answer: q.answer, note: q.note ?? "" }])));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const set = (key: string, patch: Partial<{ answer: string; note: string }>) => {
    setSaved(false);
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key]!, ...patch } }));
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await saveAnswersAction(
            controlAssessmentId,
            Object.entries(answers).map(([key, v]) => ({ key, answer: v.answer, note: v.note || null })),
          );
          if (!r.ok) setError(r.message || tc("error"));
          else {
            setSaved(true);
            router.refresh();
          }
        });
      }}
    >
      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => {
          const value = answers[q.key]!;
          return (
            <li key={q.key} className="flex flex-col gap-2 rounded-md border border-border p-3">
              <fieldset className="flex flex-col gap-2" disabled={!editable}>
                <legend className="flex flex-wrap items-start gap-2 text-sm font-medium">
                  <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
                  <span className="flex-1">{pickText(q.text, locale)}</span>
                  <Badge variant="muted">{t("levelN", { level: q.level })}</Badge>
                  {q.criterionCode ? <Badge variant="outline">{q.criterionCode}</Badge> : null}
                </legend>
                {q.evidenceHint ? <p className="text-xs text-muted-foreground">{t("evidenceHint")}: {pickText(q.evidenceHint, locale)}</p> : null}
                {q.answerType === "text" ? (
                  <Input
                    aria-label={t("answerFor", { n: i + 1 })}
                    value={value.answer}
                    onChange={(e) => set(q.key, { answer: e.target.value })}
                    maxLength={2000}
                  />
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {CHOICES[q.answerType].map((choice) => (
                      <label key={choice} className="flex items-center gap-1.5 text-sm">
                        <input
                          type="radio"
                          className="size-4 accent-teal-700"
                          name={`q-${q.key}`}
                          value={choice}
                          checked={value.answer === choice}
                          onChange={() => set(q.key, { answer: choice })}
                        />
                        {t(`answer.${choice}`)}
                      </label>
                    ))}
                  </div>
                )}
                <Input
                  aria-label={t("noteFor", { n: i + 1 })}
                  placeholder={t("notePlaceholder")}
                  value={value.note}
                  onChange={(e) => set(q.key, { note: e.target.value })}
                  maxLength={1000}
                />
              </fieldset>
            </li>
          );
        })}
      </ol>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved ? <Alert tone="success">{t("answersSaved")}</Alert> : null}
      {editable ? (
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tc("loading") : t("saveAnswers")}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
