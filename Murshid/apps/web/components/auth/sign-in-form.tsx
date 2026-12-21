"use client";
import { Alert, Button, Input, Label, Separator } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { applyUserPreferencesAction } from "@/app/actions";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";

export function SignInForm() {
  const t = useTranslations("auth");
  const router = useRouter();
  const hydrated = useHydrated();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [email, setEmail] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const { data, error: err } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    setPending(false);
    if (err) {
      setError(
        err.code === "ACCOUNT_LOCKED"
          ? t("locked")
          : err.status === 429
            ? t("rateLimited")
            : t("invalidCredentials"),
      );
      return;
    }
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) router.push("/mfa");
    else {
      await applyUserPreferencesAction();
      router.push("/dashboard");
      router.refresh();
    }
  }

  async function onSso() {
    setError(null);
    if (!email.includes("@")) {
      setError(t("ssoUnavailable"));
      return;
    }
    const { error: err } = await authClient.signIn.sso({
      email,
      callbackURL: "/dashboard",
      errorCallbackURL: "/sign-in?error=sso",
    });
    if (err) setError(t("ssoUnavailable"));
  }

  return (
    <div className="flex flex-col gap-5">
      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="email">{t("email")}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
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
        <Button type="submit" disabled={pending || !hydrated} size="lg">
          {pending ? t("signingIn") : t("signIn")}
        </Button>
      </form>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        {t("or")}
        <Separator className="flex-1" />
      </div>
      <div className="flex flex-col gap-2">
        <Button type="button" variant="outline" onClick={onSso} disabled={!hydrated}>
          {t("ssoButton")}
        </Button>
        <p className="text-xs text-muted-foreground">{t("ssoHint")}</p>
      </div>
    </div>
  );
}
