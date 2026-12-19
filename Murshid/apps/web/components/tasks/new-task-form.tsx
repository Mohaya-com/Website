"use client";
import type { Locale, TaskPriority } from "@murshid/shared";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { createTaskAction } from "@/app/(app)/tasks/actions";

const PRIORITIES: TaskPriority[] = ["low", "medium", "high", "critical"];

/** Creates a task outside a roadmap and opens it. */
export function NewTaskForm({
  locale,
  controls,
  groups,
}: {
  locale: Locale;
  controls: Array<{ id: string; label: string }>;
  groups: Array<{ id: string; label: string }>;
}) {
  const t = useTranslations("tasks");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const lines = field(form, "requiredEvidence")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => (locale === "ar" ? { ar: l, en: "" } : { ar: "", en: l }));
        const descAr = field(form, "descriptionAr");
        const descEn = field(form, "descriptionEn");
        const estimate = field(form, "estimateHours");
        const level = field(form, "targetLevel");
        start(async () => {
          setError(null);
          const result = await createTaskAction({
            title: { ar: field(form, "titleAr"), en: field(form, "titleEn") },
            description: descAr || descEn ? { ar: descAr, en: descEn } : null,
            controlId: field(form, "controlId") || null,
            targetLevel: level ? Number(level) : null,
            priority: field(form, "priority") as TaskPriority,
            startDate: field(form, "startDate") || null,
            dueDate: field(form, "dueDate") || null,
            estimateHours: estimate ? Number(estimate) : null,
            groupId: field(form, "groupId") || null,
            requiredEvidence: lines,
          });
          if (!result.ok) setError(result.message || tc("error"));
          else router.push(`/tasks/${result.data}`);
        });
      }}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-ar`}>{t("new.titleAr")}</Label>
          <Input id={`${id}-ar`} name="titleAr" dir="rtl" lang="ar" maxLength={300} required={locale === "ar"} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-en`}>{t("new.titleEn")}</Label>
          <Input id={`${id}-en`} name="titleEn" dir="ltr" lang="en" maxLength={300} required={locale === "en"} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-dar`}>{t("new.descriptionAr")}</Label>
          <Textarea id={`${id}-dar`} name="descriptionAr" dir="rtl" lang="ar" rows={3} maxLength={8000} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-den`}>{t("new.descriptionEn")}</Label>
          <Textarea id={`${id}-den`} name="descriptionEn" dir="ltr" lang="en" rows={3} maxLength={8000} />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={`${id}-control`}>{t("new.control")}</Label>
          <Select id={`${id}-control`} name="controlId" defaultValue="">
            <option value="">{t("new.noControl")}</option>
            {controls.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-level`}>{t("new.targetLevel")}</Label>
          <Select id={`${id}-level`} name="targetLevel" defaultValue="">
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-priority`}>{t("columns.priority")}</Label>
          <Select id={`${id}-priority`} name="priority" defaultValue="medium">
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t(`priority.${p}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-start`}>{t("detail.startDate")}</Label>
          <Input id={`${id}-start`} name="startDate" type="date" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-due`}>{t("detail.dueDate")}</Label>
          <Input id={`${id}-due`} name="dueDate" type="date" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-estimate`}>{t("detail.estimate")}</Label>
          <Input id={`${id}-estimate`} name="estimateHours" type="number" min={0} max={2000} inputMode="numeric" />
        </div>
        {groups.length ? (
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor={`${id}-group`}>{t("detail.group")}</Label>
            <Select id={`${id}-group`} name="groupId" defaultValue="">
              <option value="">—</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-evidence`}>{t("new.requiredEvidence")}</Label>
        <Textarea id={`${id}-evidence`} name="requiredEvidence" rows={3} dir="auto" aria-describedby={`${id}-evidence-hint`} />
        <FieldHint id={`${id}-evidence-hint`}>{t("new.requiredEvidenceHint")}</FieldHint>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" variant="accent" disabled={pending}>
          {t("new.create")}
        </Button>
      </div>
    </form>
  );
}
