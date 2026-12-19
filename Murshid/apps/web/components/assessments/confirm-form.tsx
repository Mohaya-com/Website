"use client";
import type { ControlAssessmentDetail } from "@murshid/core/assessment";
import { pickText, type Locale } from "@murshid/shared";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { confirmLevelAction } from "@/app/(app)/assessments/actions";

type Result = "met" | "partial" | "not_met";

export function ConfirmForm({ detail }: { detail: ControlAssessmentDetail }) {
  const t = useTranslations("assessments");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const ai = detail.ai;
  const [level, setLevel] = useState(String(detail.currentLevel ?? ai.level ?? ""));
  const [target, setTarget] = useState(String(detail.targetLevel ?? 3));
  const [rationale, setRationale] = useState(detail.rationale ?? (ai.rationale ? pickText(ai.rationale, locale) : ""));
  const [gaps, setGaps] = useState((detail.gaps.length ? detail.gaps : ai.gaps.map((g) => pickText(g, locale))).join("\n"));
  const [criteria, setCriteria] = useState<Record<string, Result | "">>(() =>
    Object.fromEntries(detail.criteria.map((c) => [c.id, c.result ?? c.aiResult ?? ""])),
  );
  const [override, setOverride] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = ai.level != null && level !== "" && Number(level) !== ai.level;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await confirmLevelAction(detail.id, {
            level: Number(level),
            targetLevel: target ? Number(target) : null,
            rationale,
            gaps: gaps.split("\n").map((g) => g.trim()).filter(Boolean),
            criteria: Object.entries(criteria)
              .filter(([, v]) => v !== "")
              .map(([criterionId, result]) => ({ criterionId, result: result as Result })),
            overrideReason: override.trim() || null,
          });
          if (!r.ok) setError(r.message || tc("error"));
          else router.refresh();
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm-level">{t("level")}</Label>
          <Select id="confirm-level" value={level} onChange={(e) => setLevel(e.target.value)} required>
            <option value="">—</option>
            {detail.levels.map((l) => (
              <option key={l.level} value={l.level}>
                {l.level} · {pickText(l.name, locale)}
              </option>
            ))}
          </Select>
          {changed ? <FieldHint>{t("changedFromAi", { level: ai.level! })}</FieldHint> : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="confirm-target">{t("target")}</Label>
          <Input id="confirm-target" type="number" min={1} max={5} value={target} onChange={(e) => setTarget(e.target.value)} />
        </div>
      </div>
      {detail.criteria.length > 0 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t("criteria")}</legend>
          {detail.criteria.map((c) => (
            <div key={c.id} className="flex flex-col gap-1 rounded-md border border-border p-2 sm:flex-row sm:items-center">
              <span className="flex-1 text-sm">
                <code className="text-xs text-muted-foreground">{c.code}</code> {pickText(c.text, locale)}
              </span>
              <Select
                aria-label={t("criterionResult", { code: c.code })}
                className="sm:w-40"
                value={criteria[c.id] ?? ""}
                onChange={(e) => setCriteria((p) => ({ ...p, [c.id]: e.target.value as Result | "" }))}
              >
                <option value="">—</option>
                <option value="met">{t("result.met")}</option>
                <option value="partial">{t("result.partial")}</option>
                <option value="not_met">{t("result.not_met")}</option>
              </Select>
            </div>
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-rationale">{t("rationale")}</Label>
        <Textarea id="confirm-rationale" value={rationale} onChange={(e) => setRationale(e.target.value)} minLength={10} maxLength={4000} required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-gaps">{t("gaps")}</Label>
        <Textarea id="confirm-gaps" value={gaps} onChange={(e) => setGaps(e.target.value)} />
        <FieldHint>{t("gapsHint")}</FieldHint>
      </div>
      {detail.sodConflict ? (
        <div className="flex flex-col gap-1.5">
          <Alert tone="warning">{t("sodOwner")}</Alert>
          <Label htmlFor="confirm-override">{t("overrideReason")}</Label>
          <Textarea id="confirm-override" value={override} onChange={(e) => setOverride(e.target.value)} />
          <FieldHint>{tc("reasonHint")}</FieldHint>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div>
        <Button type="submit" variant="accent" disabled={pending || level === "" || rationale.trim().length < 10}>
          {pending ? tc("loading") : t("confirm")}
        </Button>
      </div>
    </form>
  );
}
