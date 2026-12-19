"use client";
import { Alert, Button, FieldHint, Label, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { reviewEvidenceAction } from "@/app/(app)/evidence/actions";

/** Approve or reject submitted evidence; a control owner approving needs an override reason. */
export function EvidenceReviewForm({ evidenceId, needsSodOverride }: { evidenceId: string; needsSodOverride: boolean }) {
  const t = useTranslations("evidence.review");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const decide = (verdict: "approve" | "reject") =>
    start(async () => {
      setError(null);
      const result = await reviewEvidenceAction(evidenceId, {
        verdict,
        ...(reason.trim() ? { reason } : {}),
        ...(verdict === "approve" && override.trim() ? { sodOverrideReason: override } : {}),
      });
      if (!result.ok) setError(result.message || tc("error"));
      else {
        setDone(true);
        router.refresh();
      }
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-reason`}>{t("reason")}</Label>
        <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={2000} dir="auto" aria-describedby={`${id}-reason-hint`} />
        <FieldHint id={`${id}-reason-hint`}>{t("reasonHint")}</FieldHint>
      </div>
      {needsSodOverride ? (
        <div className="flex flex-col gap-1.5">
          <Alert tone="warning">{t("sodOverrideHint")}</Alert>
          <Label htmlFor={`${id}-override`}>{t("sodOverride")}</Label>
          <Textarea id={`${id}-override`} value={override} onChange={(e) => setOverride(e.target.value)} rows={2} maxLength={2000} dir="auto" />
        </div>
      ) : null}
      <div aria-live="polite">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {done ? <Alert tone="success">{t("done")}</Alert> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="accent"
          disabled={pending || (needsSodOverride && override.trim().length < 10)}
          onClick={() => decide("approve")}
        >
          {t("approve")}
        </Button>
        <Button type="button" variant="destructive" disabled={pending || reason.trim().length < 10} onClick={() => decide("reject")}>
          {t("reject")}
        </Button>
      </div>
    </div>
  );
}
