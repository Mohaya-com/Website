"use client";
import type { RoadmapItemView } from "@murshid/core/planning";
import { Alert, Button, Input, Label, Select, Textarea } from "@murshid/ui";
import { Dialog, DialogContent, DialogTrigger } from "@murshid/ui/dialog";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { updateRoadmapItemAction } from "@/app/(app)/roadmaps/actions";

export function ItemEditor({ item }: { item: RoadmapItemView }) {
  const t = useTranslations("roadmaps");
  const tc = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? { ar: "", en: "" });
  const [level, setLevel] = useState(String(item.targetLevel));
  const [effort, setEffort] = useState(String(item.effortDays));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          {t("edit")}
          <span className="sr-only">: {title.en || title.ar}</span>
        </Button>
      </DialogTrigger>
      <DialogContent title={t("editItem")} closeLabel={tc("close")} className="max-w-2xl">
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await updateRoadmapItemAction(item.id, {
                title,
                description,
                targetLevel: Number(level),
                effortDays: Number(effort),
              });
              if (!r.ok) setError(r.message || tc("error"));
              else {
                setOpen(false);
                router.refresh();
              }
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`it-ar-${item.id}`}>{t("titleAr")}</Label>
              <Input id={`it-ar-${item.id}`} dir="rtl" lang="ar" value={title.ar} onChange={(e) => setTitle({ ...title, ar: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`it-en-${item.id}`}>{t("titleEn")}</Label>
              <Input id={`it-en-${item.id}`} dir="ltr" lang="en" value={title.en} onChange={(e) => setTitle({ ...title, en: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`id-ar-${item.id}`}>{t("descriptionAr")}</Label>
              <Textarea id={`id-ar-${item.id}`} dir="rtl" lang="ar" value={description.ar} onChange={(e) => setDescription({ ...description, ar: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`id-en-${item.id}`}>{t("descriptionEn")}</Label>
              <Textarea id={`id-en-${item.id}`} dir="ltr" lang="en" value={description.en} onChange={(e) => setDescription({ ...description, en: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`il-${item.id}`}>{t("targetLevel")}</Label>
              <Select id={`il-${item.id}`} value={level} onChange={(e) => setLevel(e.target.value)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`ie-${item.id}`}>{t("effortDays")}</Label>
              <Input id={`ie-${item.id}`} type="number" min={1} max={400} value={effort} onChange={(e) => setEffort(e.target.value)} />
            </div>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" disabled={pending || (!title.ar.trim() && !title.en.trim())}>
              {pending ? tc("loading") : tc("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
