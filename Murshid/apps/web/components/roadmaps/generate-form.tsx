"use client";
import { Alert, Button, Input, Label } from "@murshid/ui";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { generateRoadmapAction } from "@/app/(app)/roadmaps/actions";

export function GenerateRoadmapForm({ goalId, defaultStart, disabled }: { goalId: string; defaultStart: string; disabled: boolean }) {
  const t = useTranslations("roadmaps");
  const tc = useTranslations("common");
  const ta = useTranslations("advisor");
  const router = useRouter();
  const [startDate, setStartDate] = useState(defaultStart);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await generateRoadmapAction(goalId, startDate || null);
          if (r.ok) router.push(`/roadmaps/${r.data}`);
          else setError(r.message || tc("error"));
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`start-${goalId}`}>{t("startDate")}</Label>
          <Input id={`start-${goalId}`} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
        <Button type="submit" variant="accent" disabled={disabled || pending}>
          <Sparkles aria-hidden />
          {pending ? ta("thinking") : t("generate")}
        </Button>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </form>
  );
}
