"use client";
import type { AssignmentRecommendation } from "@murshid/core/assignment";
import { Alert, Badge, Button, FieldHint, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { decideAssignmentAction } from "@/app/(app)/tasks/actions";
import { OVERRIDABLE, SCORE_COMPONENTS } from "./labels";

/**
 * The assignment engine's recommendation: the top three with how each score was reached, the
 * suggested reviewers, and a way to choose someone else with a reason (an override).
 */
export function AssignmentPanel({ rec }: { rec: AssignmentRecommendation }) {
  const t = useTranslations("tasks.assignment");
  const tc = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const id = useId();
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const percent = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const totalWeight = SCORE_COMPONENTS.reduce((s, k) => s + Math.max(rec.policy.weights[k], 0), 0) || 1;
  const maxPoints = (k: (typeof SCORE_COMPONENTS)[number]) =>
    format.number((Math.max(rec.policy.weights[k], 0) / totalWeight) * 100, { maximumFractionDigits: 0 });
  const recommendedId = rec.top[0]?.membershipId ?? null;
  const recommendedReviewer = rec.reviewers[0]?.membershipId ?? null;

  const decide = (kind: "executor" | "reviewer", chosenId: string, why?: string) =>
    start(async () => {
      setError(null);
      setDone(null);
      const result = await decideAssignmentAction(rec.taskId, kind, chosenId, why);
      if (!result.ok) setError(result.message || tc("error"));
      else {
        setDone(t("assigned"));
        setChosen("");
        setReason("");
        router.refresh();
      }
    });

  const overrideOptions = [
    ...rec.top.slice(1).map((c) => ({ id: c.membershipId, label: `${c.name} · ${t("score", { score: c.score })}` })),
    ...rec.rest.map((c) => ({ id: c.membershipId, label: `${c.name} · ${t("score", { score: c.score })}` })),
    ...rec.excluded
      .filter((e) => e.reasons.every((r) => (OVERRIDABLE as readonly string[]).includes(r)))
      .map((e) => ({ id: e.membershipId, label: `${e.name} · ${e.reasons.map((r) => t(`exclusion.${r}`)).join("، ")}` })),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="text-sm">
        <h3 className="font-medium">{t("needs")}</h3>
        {rec.needs.requiredSkills.length || rec.needs.certifications.length ? (
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {rec.needs.requiredSkills.map((s) => (
              <li key={s.key}>
                <Badge variant="muted">
                  <bdi>{s.key.replaceAll("_", " ")}</bdi> ≥ {s.level}
                </Badge>
              </li>
            ))}
            {rec.needs.certifications.map((c) => (
              <li key={c}>
                <Badge variant="outline">
                  <bdi>{c}</bdi>
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{t("noNeeds")}</p>
        )}
        <p className="mt-1 text-muted-foreground">{t("estimate", { hours: rec.needs.estimateHours })}</p>
      </div>

      {rec.top.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noCandidates")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {rec.top.map((c, i) => {
            const current = rec.current.ownerId === c.membershipId;
            return (
              <li key={c.membershipId} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {i + 1}. {c.name}
                    </span>
                    <Badge variant={i === 0 ? "accent" : "default"}>{t("score", { score: format.number(c.score, { maximumFractionDigits: 0 }) })}</Badge>
                    {current ? <Badge variant="success">{t("current")}</Badge> : null}
                  </div>
                  {i === 0 && !current ? (
                    <Button type="button" size="sm" variant="accent" disabled={pending} onClick={() => decide("executor", c.membershipId)}>
                      {t("assign")}
                      <span className="sr-only"> {c.name}</span>
                    </Button>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("load", { before: percent(c.loadBefore), after: percent(c.loadAfter) })} · {t("onTime", { rate: percent(c.onTimeRate) })}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
                  {SCORE_COMPONENTS.map((k) => (
                    <div key={k} className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">{t(`components.${k}`)}</dt>
                      <dd className="tabular-nums">
                        {t("points", { points: format.number(c.breakdown[k].points, { maximumFractionDigits: 1 }), max: maxPoints(k) })}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
        </ol>
      )}

      {rec.excluded.length ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {t("excluded")} ({rec.excluded.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {rec.excluded.map((e) => (
              <li key={e.membershipId}>
                {e.name}: <span className="text-muted-foreground">{e.reasons.map((r) => t(`exclusion.${r}`)).join("، ")}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {overrideOptions.length ? (
        rec.canOverride ? (
          <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
            <legend className="px-1 text-sm font-medium">{t("override")}</legend>
            <FieldHint>{t("overrideHint")}</FieldHint>
            <Label htmlFor={`${id}-person`}>{t("person")}</Label>
            <Select id={`${id}-person`} value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">—</option>
              {overrideOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Label htmlFor={`${id}-reason`}>{t("reason")}</Label>
            <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={2000} />
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending || !chosen || chosen === recommendedId || reason.trim().length < 10}
                onClick={() => decide("executor", chosen, reason)}
              >
                {t("confirm")}
              </Button>
            </div>
          </fieldset>
        ) : (
          <p className="text-xs text-muted-foreground">{t("overrideNotAllowed")}</p>
        )
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("reviewers")}</h3>
        {rec.reviewers.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noCandidates")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rec.reviewers.slice(0, 4).map((r) => {
              const current = rec.current.reviewerId === r.membershipId;
              const isOverride = r.membershipId !== recommendedReviewer;
              return (
                <li key={r.membershipId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    {r.name}
                    {r.isDomainOwner ? <Badge variant="muted">{t("domainOwner")}</Badge> : null}
                    {current ? <Badge variant="success">{t("currentReviewer")}</Badge> : null}
                    <span className="text-xs text-muted-foreground">{t("reviewLoad", { count: r.reviewLoad })}</span>
                  </span>
                  {!current && (!isOverride || rec.canOverride) ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending || (isOverride && reason.trim().length < 10)}
                      onClick={() => decide("reviewer", r.membershipId, isOverride ? reason : undefined)}
                    >
                      {t("makeReviewer")}
                      <span className="sr-only"> {r.name}</span>
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div aria-live="polite">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {done ? <Alert tone="success">{done}</Alert> : null}
      </div>
    </div>
  );
}
