"use client";
import { Alert, Button, Input, Label } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import QRCode from "qrcode";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";

export function MfaSetup() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [step, setStep] = useState<{ qr: string; secret: string; backupCodes: string[] } | null>(null);
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const { data, error: err } = await authClient.twoFactor.enable({
      password: String(new FormData(event.currentTarget).get("password")),
    });
    setPending(false);
    if (err || !data || data.method !== "totp") {
      setError(t("invalidCredentials"));
      return;
    }
    const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
    setStep({
      qr: await QRCode.toDataURL(data.totpURI, { margin: 1, width: 200 }),
      secret,
      backupCodes: data.backupCodes,
    });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const { error: err } = await authClient.twoFactor.verifyTotp({
      code: String(new FormData(event.currentTarget).get("code")).trim(),
    });
    setPending(false);
    if (err) {
      setError(t("invalidCode"));
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  if (!step) {
    return (
      <form method="post" onSubmit={start} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="password">{t("password")}</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            dir="ltr"
          />
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button type="submit" disabled={pending || !hydrated}>
          {t("start")}
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">{t("mfaSetupStep2")}</p>
      <img
        src={step.qr}
        alt=""
        width={200}
        height={200}
        className="self-center rounded-xl border border-border bg-white p-2"
      />
      <div className="text-xs text-muted-foreground">
        {t("mfaSecret")}: <code className="break-all">{step.secret}</code>
      </div>
      <details className="rounded-md border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">{t("backupCodesTitle")}</summary>
        <p className="mt-2 text-xs text-muted-foreground">{t("backupCodesHint")}</p>
        <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-xs" dir="ltr">
          {step.backupCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </details>
      <form method="post" onSubmit={verify} className="flex flex-col gap-3">
        <Label htmlFor="code">{t("code")}</Label>
        <Input
          id="code"
          name="code"
          required
          dir="ltr"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          autoComplete="one-time-code"
          className="text-center tracking-widest"
        />
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button type="submit" disabled={pending || !hydrated}>
          {t("verify")}
        </Button>
      </form>
    </div>
  );
}
