"use client";
import { Alert, Button, FieldHint, Label, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { addCommentAction } from "@/app/(app)/tasks/actions";

/** Adds a comment; people ticked under "Mention people" are notified and can open the task. */
export function CommentForm({ taskId, people }: { taskId: string; people: Array<{ id: string; name: string }> }) {
  const t = useTranslations("tasks.comments");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toggle = (person: string) =>
    setMentions((list) => (list.includes(person) ? list.filter((p) => p !== person) : [...list, person]));

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const result = await addCommentAction(taskId, body, mentions);
          if (!result.ok) setError(result.message || tc("error"));
          else {
            setBody("");
            setMentions([]);
            router.refresh();
          }
        });
      }}
    >
      <Label htmlFor={`${id}-body`}>{t("label")}</Label>
      <Textarea id={`${id}-body`} value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} dir="auto" required />
      {people.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer">
            {t("mention")}
            {mentions.length ? ` (${mentions.length})` : ""}
          </summary>
          <FieldHint className="mt-1">{t("mentionHint")}</FieldHint>
          <fieldset className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
            <legend className="sr-only">{t("mention")}</legend>
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2">
                <input type="checkbox" className="size-4" checked={mentions.includes(p.id)} onChange={() => toggle(p.id)} />
                {p.name}
              </label>
            ))}
          </fieldset>
        </details>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" size="sm" disabled={pending || !body.trim()}>
          {t("add")}
        </Button>
      </div>
    </form>
  );
}
