"use client";
import { buttonVariants, cn } from "@murshid/ui";
import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { uploadDocumentAction } from "@/app/(app)/setup/actions";

/** Uploads one required document straight away (domain-by-domain mode). */
export function ItemUpload({ controlId, documentType, label }: { controlId: string; documentType: string; label: string }) {
  const t = useTranslations("setup.documents");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-end gap-1">
      <label className={cn(buttonVariants({ variant: "outline", size: "sm" }), "relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring", pending && "opacity-60")}>
        <Upload className="size-3.5" aria-hidden />
        <span>
          {pending ? t("uploading") : t("upload")}
          <span className="sr-only">: {label}</span>
        </span>
        <input
          type="file"
          className="sr-only"
          disabled={pending}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const form = new FormData();
            form.set("file", file);
            form.set("controlId", controlId);
            form.set("documentType", documentType);
            start(async () => {
              setError(null);
              const r = await uploadDocumentAction(form);
              if (!r.ok) setError(r.message || tc("error"));
              router.refresh();
            });
          }}
        />
      </label>
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}
