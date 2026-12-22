"use client";
import { Alert, Button, FieldHint, Input, Label, Select, Textarea } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { manualEntryAction, removeExemptionAction } from "@/app/(app)/setup/actions";

type Mode = "link" | "record" | "exempt";

/**
 * One missing document in step 5: «Enter» opens a small form for a link, a record in another
 * system or «does not apply» with the reason. An exempt item offers «Undo» instead.
 */
export function ManualEntry({
  controlId,
  documentType,
  exempt,
  label,
  itemLabel,
  undoLabel,
}: {
  controlId: string;
  documentType: string;
  exempt: boolean;
  /** «Enter the policy for control 3.3.8»: names the form. */
  label: string;
  /** «the policy for control 3.3.8»: read after the button's visible «Enter». */
  itemLabel: string;
  /** «“does not apply” for the policy of control 3.3.8»: read after «Undo». */
  undoLabel: string;
}) {
  const t = useTranslations("setup.manual");
  const tc = useTranslations("common");
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("link");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (exempt) {
    return (
      <div className="flex flex-col items-start gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await removeExemptionAction(controlId, documentType);
              if (!r.ok) setError(r.message || tc("error"));
              router.refresh();
            })
          }
        >
          <span>
            {t("undo")}
            <span className="sr-only">: {undoLabel}</span>
          </span>
        </Button>
        {error ? <Alert tone="error">{error}</Alert> : null}
      </div>
    );
  }

  if (!open) {
    return (
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          <span>
            {t("enter")}
            <span className="sr-only">: {itemLabel}</span>
          </span>
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-border p-3"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await manualEntryAction(
            mode === "link"
              ? { mode, controlId, documentType, url: value.trim() }
              : mode === "record"
                ? { mode, controlId, documentType, reference: value.trim() }
                : { mode, controlId, documentType, reason: value.trim() },
          );
          if (!r.ok) {
            setError(r.message || tc("error"));
            return;
          }
          setOpen(false);
          setValue("");
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-mode`}>{t("mode")}</Label>
          <Select id={`${id}-mode`} value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            <option value="link">{t("modeLink")}</option>
            <option value="record">{t("modeRecord")}</option>
            <option value="exempt">{t("modeExempt")}</option>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-value`}>{mode === "link" ? t("url") : mode === "record" ? t("reference") : t("reason")}</Label>
          {mode === "exempt" ? (
            <>
              <Textarea id={`${id}-value`} dir="auto" required minLength={10} maxLength={2000} value={value} onChange={(e) => setValue(e.target.value)} />
              <FieldHint>{t("reasonHint")}</FieldHint>
            </>
          ) : (
            <Input
              id={`${id}-value`}
              dir="ltr"
              type={mode === "link" ? "url" : "text"}
              required
              maxLength={mode === "link" ? 2000 : 300}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </div>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? tc("loading") : t("save")}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          {t("cancel")}
        </Button>
      </div>
    </form>
  );
}
