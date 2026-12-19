"use client";
import { Alert, Button, Input } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { updateQuickWinAction } from "@/app/(app)/roadmaps/actions";

export function QuickWinEffort({ id, effort, label }: { id: string; effort: number; label: string }) {
  const t = useTranslations("roadmaps");
  const tc = useTranslations("common");
  const router = useRouter();
  const [value, setValue] = useState(String(effort));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await updateQuickWinAction(id, { effortDays: Number(value) });
          if (!r.ok) setError(r.message || tc("error"));
          else router.refresh();
        });
      }}
    >
      <Input
        aria-label={t("effortFor", { title: label })}
        type="number"
        min={0.5}
        max={400}
        step={0.5}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="h-8 w-20"
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending || Number(value) === effort}>
        {tc("save")}
        <span className="sr-only">: {label}</span>
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </form>
  );
}
