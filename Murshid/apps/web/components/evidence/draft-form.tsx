"use client";
import { Alert, Button, Input, Label, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { updateDraftAction } from "@/app/(app)/evidence/actions";

/** Edits a draft's details. The file itself can't change; upload a new version instead. */
export function EvidenceDraftForm({
  evidenceId,
  initial,
}: {
  evidenceId: string;
  initial: { title: string; description: string | null; periodStart: string | null; periodEnd: string | null; validUntil: string | null };
}) {
  const t = useTranslations("evidence");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const value = (name: string) => String(form.get(name) ?? "").trim() || null;
        start(async () => {
          setMessage(null);
          const result = await updateDraftAction(evidenceId, {
            title: value("title") ?? "",
            description: value("description"),
            periodStart: value("periodStart"),
            periodEnd: value("periodEnd"),
            validUntil: value("validUntil"),
          });
          if (!result.ok) setMessage({ tone: "error", text: result.message || tc("error") });
          else {
            setMessage({ tone: "success", text: t("draft.saved") });
            router.refresh();
          }
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>{t("upload.titleLabel")}</Label>
        <Input id={`${id}-title`} name="title" defaultValue={initial.title} required maxLength={300} dir="auto" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-from`}>{t("upload.periodStart")}</Label>
          <Input id={`${id}-from`} name="periodStart" type="date" defaultValue={initial.periodStart ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-to`}>{t("upload.periodEnd")}</Label>
          <Input id={`${id}-to`} name="periodEnd" type="date" defaultValue={initial.periodEnd ?? ""} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-valid`}>{t("upload.validUntil")}</Label>
          <Input id={`${id}-valid`} name="validUntil" type="date" defaultValue={initial.validUntil ?? ""} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-desc`}>{t("upload.description")}</Label>
        <Textarea id={`${id}-desc`} name="description" rows={2} defaultValue={initial.description ?? ""} maxLength={4000} dir="auto" />
      </div>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {t("draft.save")}
        </Button>
      </div>
    </form>
  );
}
