"use client";
import { Alert, Button, FieldHint, Input, Label } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/action";

/** Uploads a file to a server action taking FormData (fields: file, title). */
export function UploadForm({
  action,
  accept,
  idPrefix,
}: {
  action: (form: FormData) => Promise<ActionResult<{ status: string; chunkCount: number; error: string | null }>>;
  accept: string;
  idPrefix: string;
}) {
  const t = useTranslations("knowledge");
  const tc = useTranslations("common");
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [message, setMessage] = useState<{ tone: "error" | "success" | "warning"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      ref={formRef}
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => {
          setMessage(null);
          const r = await action(form);
          if (!r.ok) setMessage({ tone: "error", text: r.message || tc("error") });
          else if (r.data.status === "failed") setMessage({ tone: "warning", text: t("ingestFailed", { error: r.data.error ?? "" }) });
          else {
            setMessage({ tone: "success", text: t("ingested", { count: r.data.chunkCount }) });
            formRef.current?.reset();
          }
          router.refresh();
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-file`}>{t("file")}</Label>
        <Input id={`${idPrefix}-file`} name="file" type="file" accept={accept} required className="py-1.5" />
        <FieldHint>{t("fileHint")}</FieldHint>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-title`}>{t("docTitle")}</Label>
        <Input id={`${idPrefix}-title`} name="title" maxLength={300} />
      </div>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? t("uploading") : t("upload")}
        </Button>
      </div>
    </form>
  );
}
