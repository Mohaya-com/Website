"use client";
import type { BestPracticeView } from "@murshid/core/advisor";
import { Alert, Button } from "@murshid/ui";
import { Sparkles } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { bestPracticeAction } from "@/app/(app)/advisor/actions";
import { AnswerText, CitationList } from "@/components/ai/answer";
import { GroundingBadge } from "@/components/ai/grounding-badge";

/** "What good looks like" for a control, from the knowledge base when it has something. */
export function BestPracticePanel({ controlId, available }: { controlId: string; available: boolean }) {
  const t = useTranslations("advisor");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [view, setView] = useState<BestPracticeView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      {!view ? (
        <div>
          <Button
            variant="outline"
            disabled={!available || pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await bestPracticeAction(controlId, locale);
                if (r.ok) setView(r.data);
                else setError(r.message || tc("error"));
              })
            }
          >
            <Sparkles aria-hidden />
            {pending ? t("thinking") : t("bestPracticeButton")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <GroundingBadge grounding={view.grounding} />
          <AnswerText text={view.text} citations={view.citations} anchor={`bp-${controlId}`} />
          <CitationList citations={view.citations} anchor={`bp-${controlId}`} />
          <p className="text-xs text-muted-foreground">{t("disclaimer")}</p>
        </div>
      )}
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
