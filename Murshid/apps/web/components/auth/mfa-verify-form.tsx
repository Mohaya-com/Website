"use client";
import { Alert, Button, Input, Label } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { applyUserPreferencesAction } from "@/app/actions";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";

export function MfaVerifyForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [backup, setBackup] = useState(false);
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    setPending(true);
    setError(null);
    const result = backup
      ? await authClient.twoFactor.verifyBackupCode({ code })
      : await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (result.error) {
      setError(result.error.status === 429 ? t("rateLimited") : t("invalidCode"));
      return;
    }
    await applyUserPreferencesAction();
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code">{backup ? t("backupCode") : t("code")}</Label>
        <Input
          id="code"
          name="code"
          required
          autoFocus
          dir="ltr"
          inputMode={backup ? "text" : "numeric"}
          autoComplete="one-time-code"
          pattern={backup ? undefined : "[0-9]{6}"}
          maxLength={backup ? 32 : 6}
          className="text-center tracking-widest"
        />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" size="lg" disabled={pending || !hydrated}>
        {t("verify")}
      </Button>
      <Button type="button" variant="link" onClick={() => setBackup((b) => !b)}>
        {backup ? t("code") : t("useBackup")}
      </Button>
    </form>
  );
}
