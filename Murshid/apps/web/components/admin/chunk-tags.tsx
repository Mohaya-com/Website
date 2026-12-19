"use client";
import { Alert, Button, Input } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { setChunkTagsAction } from "@/app/(app)/admin/knowledge/actions";

export function ChunkTags({ chunkId, keys, ordinal }: { chunkId: string; keys: string[]; ordinal: number }) {
  const t = useTranslations("knowledge");
  const tc = useTranslations("common");
  const router = useRouter();
  const [value, setValue] = useState(keys.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await setChunkTagsAction(chunkId, value.split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean));
          if (!r.ok) setError(r.message || tc("error"));
          else router.refresh();
        });
      }}
    >
      <div className="flex items-center gap-2">
        <Input aria-label={t("tagsFor", { n: ordinal + 1 })} dir="ltr" value={value} onChange={(e) => setValue(e.target.value)} className="h-8" placeholder={t("tagsPlaceholder")} />
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {tc("save")}
          <span className="sr-only">: {t("tagsFor", { n: ordinal + 1 })}</span>
        </Button>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </form>
  );
}
