"use client";
import { Alert, Button, Input, Label, Textarea } from "@murshid/ui";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { openBreakGlassAction } from "@/app/platform/actions";
import { switchTenantAction } from "@/app/actions";
import { useHydrated } from "@/lib/use-hydrated";

export function BreakGlassForm({ tenantId, tenantName }: { tenantId: string; tenantName: string }) {
  const t = useTranslations("platform");
  const tc = useTranslations("common");
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  const id = `bg-${tenantId}`;

  if (state?.ok) {
    return (
      <div className="flex flex-col gap-2">
        <Alert tone="success">{t("opened")}</Alert>
        <form action={switchTenantAction}>
          <input type="hidden" name="tenantId" value={tenantId} />
          <Button type="submit" size="sm">
            {tenantName}
          </Button>
        </form>
      </div>
    );
  }

  return (
    <details>
      <summary className="cursor-pointer text-sm text-accent">{t("breakGlass")}</summary>
      <form
        method="post"
        className="mt-2 flex max-w-sm flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () =>
            setState(
              await openBreakGlassAction({ tenantId, reason, minutes }).then((r) =>
                r.ok ? { ok: true, message: "" } : { ok: false, message: r.message },
              ),
            ),
          );
        }}
      >
        <p className="text-xs text-muted-foreground">{t("breakGlassHint")}</p>
        <Label htmlFor={`${id}-reason`}>{tc("reason")}</Label>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("reasonPlaceholder")}
          required
          minLength={10}
        />
        <Label htmlFor={`${id}-minutes`}>{t("minutes")}</Label>
        <Input
          id={`${id}-minutes`}
          type="number"
          min={5}
          max={240}
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
        />
        {state && !state.ok ? <Alert tone="error">{state.message}</Alert> : null}
        <Button
          type="submit"
          variant="destructive"
          size="sm"
          disabled={pending || !hydrated || reason.trim().length < 10}
        >
          {t("breakGlass")}
        </Button>
      </form>
    </details>
  );
}
