"use client";
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Input, Label, Select } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { createGoalAction } from "@/app/(app)/roadmaps/actions";

export function GoalForm({ frameworks }: { frameworks: Array<{ id: string; label: string }> }) {
  const t = useTranslations("roadmaps");
  const tc = useTranslations("common");
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(frameworks[0] ? [frameworks[0].id] : []);
  const [ar, setAr] = useState("");
  const [en, setEn] = useState("");
  const [level, setLevel] = useState("3");
  const [deadline, setDeadline] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("newGoal")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await createGoalAction({ frameworkIds: selected, statement: { ar, en }, targetLevel: Number(level), deadline });
              if (!r.ok) setError(r.message || tc("error"));
              else {
                setAr("");
                setEn("");
                router.refresh();
              }
            });
          }}
        >
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium">{t("frameworks")}</legend>
            {frameworks.map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-gold-800"
                  checked={selected.includes(f.id)}
                  onChange={(e) => setSelected((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))}
                />
                {f.label}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="goal-ar">{t("statementAr")}</Label>
            <Input id="goal-ar" dir="rtl" lang="ar" value={ar} onChange={(e) => setAr(e.target.value)} maxLength={500} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="goal-en">{t("statementEn")}</Label>
            <Input id="goal-en" dir="ltr" lang="en" value={en} onChange={(e) => setEn(e.target.value)} maxLength={500} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="goal-level">{t("targetLevel")}</Label>
              <Select id="goal-level" value={level} onChange={(e) => setLevel(e.target.value)}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="goal-deadline">{t("deadline")}</Label>
              <Input id="goal-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} required />
            </div>
          </div>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div>
            <Button type="submit" variant="accent" disabled={pending || !selected.length || (!ar.trim() && !en.trim()) || !deadline}>
              {pending ? tc("loading") : t("createGoal")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
