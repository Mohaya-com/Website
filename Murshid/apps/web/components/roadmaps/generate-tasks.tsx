"use client";
import { Alert, Button, FieldHint } from "@murshid/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { generateTasksAction } from "@/app/(app)/roadmaps/actions";

/** Turns an approved roadmap into tasks; running it again only adds what is missing. */
export function GenerateTasks({ roadmapId }: { roadmapId: string }) {
  const t = useTranslations("roadmapTasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="accent"
          disabled={pending}
          aria-busy={pending || undefined}
          onClick={() =>
            start(async () => {
              setMessage(null);
              const result = await generateTasksAction(roadmapId);
              if (!result.ok) setMessage({ tone: "error", text: result.message || tc("error") });
              else {
                setMessage({ tone: "success", text: t("generated", { created: result.data.created, skipped: result.data.skipped }) });
                router.refresh();
              }
            })
          }
        >
          {pending ? tc("loading") : t("generate")}
        </Button>
        <Button asChild variant="outline">
          <Link href={`/tasks?view=gantt&roadmap=${roadmapId}`}>{t("viewTasks")}</Link>
        </Button>
      </div>
      <FieldHint>{t("generateHint")}</FieldHint>
      <div aria-live="polite">{message ? <Alert tone={message.tone}>{message.text}</Alert> : null}</div>
    </div>
  );
}
