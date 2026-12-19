"use client";
import { Alert, Button, FieldHint, Label, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { decideAction } from "@/app/(app)/approvals/actions";

export function DecisionForm({ requestId, subjectType, repeatApprover }: { requestId: string; subjectType: string; repeatApprover: boolean }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [override, setOverride] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const decide = (verdict: "approve" | "reject") =>
    start(async () => {
      setError(null);
      const r = await decideAction(requestId, subjectType, { verdict, reason, overrideReason: override.trim() || null });
      if (!r.ok) setError(r.message || tc("error"));
      else router.refresh();
    });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`reason-${requestId}`}>{t("comment")}</Label>
        <Textarea id={`reason-${requestId}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} />
        <FieldHint>{t("commentHint")}</FieldHint>
      </div>
      {repeatApprover ? (
        <div className="flex flex-col gap-1.5">
          <Alert tone="warning">{t("repeatWarning")}</Alert>
          <Label htmlFor={`override-${requestId}`}>{t("overrideReason")}</Label>
          <Textarea id={`override-${requestId}`} value={override} onChange={(e) => setOverride(e.target.value)} maxLength={2000} />
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="accent" disabled={pending} onClick={() => decide("approve")}>
          {t("approve")}
        </Button>
        <Button variant="destructive" disabled={pending || !reason.trim()} onClick={() => decide("reject")}>
          {t("reject")}
        </Button>
      </div>
    </div>
  );
}
