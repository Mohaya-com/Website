"use client";
import type { MessageView } from "@murshid/core/advisor";
import { Alert, Button, Label, Textarea } from "@murshid/ui";
import { Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { askAction } from "@/app/(app)/advisor/actions";
import { AnswerText, CitationList } from "@/components/ai/answer";
import { GroundingBadge } from "@/components/ai/grounding-badge";

export function AdvisorChat({
  conversationId,
  messages,
  controlId,
  controlLabel,
  available,
}: {
  conversationId: string | null;
  messages: MessageView[];
  controlId: string | null;
  controlLabel: string | null;
  available: boolean;
}) {
  const t = useTranslations("advisor");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = () => {
    const q = question.trim();
    if (q.length < 2) return;
    start(async () => {
      setError(null);
      setAsked(q);
      const result = await askAction({ conversationId, question: q, controlId, locale });
      if (!result.ok) {
        setError(result.message || tc("error"));
        setAsked(null);
        return;
      }
      setQuestion("");
      setAsked(null);
      if (!conversationId) router.push(`/advisor/${result.data.conversationId}`);
      else router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {controlLabel ? <Alert tone="info">{t("focus", { control: controlLabel })}</Alert> : null}
      <ol className="flex flex-col gap-4" aria-live="polite">
        {messages.length === 0 && !asked ? (
          <li className="rounded-lg border border-dashed border-border bg-surface px-4 py-8 text-center text-sm text-muted-foreground">
            {t("empty")}
          </li>
        ) : null}
        {messages.map((m) =>
          m.role === "user" ? (
            <li key={m.id} className="ms-auto max-w-[85%] rounded-lg bg-navy-900 px-4 py-3 text-sm text-white">
              <span className="sr-only">{t("you")}: </span>
              <p className="whitespace-pre-line">{m.content}</p>
            </li>
          ) : (
            <li key={m.id} className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-navy-700">{t("assistant")}</span>
                <GroundingBadge grounding={m.grounding} />
              </div>
              <AnswerText text={m.content} citations={m.citations} uncited={m.uncitedParagraphs} anchor={`m-${m.id}`} />
              <CitationList citations={m.citations} anchor={`m-${m.id}`} />
            </li>
          ),
        )}
        {asked ? (
          <>
            <li className="ms-auto max-w-[85%] rounded-lg bg-navy-900 px-4 py-3 text-sm text-white">
              <p className="whitespace-pre-line">{asked}</p>
            </li>
            <li className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted-foreground" role="status">
              {t("thinking")}
            </li>
          </>
        ) : null}
      </ol>
      <form
        className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <Label htmlFor="question">{t("ask")}</Label>
        <Textarea
          id="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={t("placeholder")}
          disabled={!available || pending}
          maxLength={4000}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{t("disclaimer")}</p>
          <Button type="submit" variant="accent" disabled={!available || pending || question.trim().length < 2}>
            <Send aria-hidden className="rtl:-scale-x-100" />
            {pending ? t("sending") : t("send")}
          </Button>
        </div>
      </form>
    </div>
  );
}
