import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { AuthLayout } from "@/layouts/auth-layout";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { PasswordInput } from "@/components/password-input";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { AuthError, login } from "@/features/auth/api";
import { HOME_BY_ROLE, loadContext, useSession } from "@/features/auth/session";
import { enabledHere, needsMfaStep, PasskeyError, passkeySupported, queueOffer, signInWithBiometric } from "@/features/passkey/api";
import { BiometricLoginButton } from "@/features/passkey/ui";
import { supabase } from "@/services/supabase";
import { LOGIN_ROLES, loginFormSchema, ROLE_FROM_QUERY, type LoginForm, type LoginRole } from "@/features/auth/schemas";


export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [params, setParams] = useSearchParams();
  const role: LoginRole = ROLE_FROM_QUERY[params.get("role") ?? ""] ?? "RESIDENT";
  const [showForgot, setShowForgot] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const notice = params.get("notice");
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState<string | null>(null);
  const showBio = passkeySupported();
  const bioFirst = showBio && enabledHere();

  async function biometric() {
    setBioBusy(true);
    setBioError(null);
    setServerError(null);
    try {
      await signInWithBiometric();
      const ctx = await loadContext();
      const m = ctx?.memberships[0];
      if (!ctx || !m || ctx.profile.status !== "active") {
        await supabase().auth.signOut();
        throw new PasskeyError("ACCOUNT_INACTIVE");
      }
      const mfa = await needsMfaStep();
      await refresh();
      navigate(mfa ? "/mfa" : HOME_BY_ROLE[m.role], { replace: true });
    } catch (e) {
      const k = e instanceof PasskeyError ? e.message : "UNKNOWN";
      if (k !== "CANCELLED") setBioError(k);
    } finally {
      setBioBusy(false);
    }
  }

  const bioBlock = (
    <div className="grid gap-3">
      {bioError ? <Alert tone="error" title={t(`passkey.errors.${bioError}`, { defaultValue: t("passkey.errors.UNKNOWN") })} /> : null}
      <BiometricLoginButton onClick={() => void biometric()} busy={bioBusy} prominent={bioFirst} />
    </div>
  );
  const divider = (
    <p className="flex items-center gap-3 text-sm text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t("passkey.orPassword")}</p>
  );

  const form = useForm<LoginForm>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { identifier: "", password: "", remember: false },
  });
  const { errors, isSubmitting } = form.formState;

  function selectRole(r: LoginRole) {
    const key = Object.entries(ROLE_FROM_QUERY).find(([, v]) => v === r)?.[0] ?? "resident";
    setParams({ role: key }, { replace: true });
    setServerError(null);
    form.reset({ identifier: "", password: "", remember: form.getValues("remember") });
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      const { mfaRequired } = await login(role, values.identifier, values.password, values.remember);
      if (showBio && !enabledHere()) queueOffer();
      await refresh();
      navigate(mfaRequired ? "/mfa" : HOME_BY_ROLE[role], { replace: true });
    } catch (e) {
      setServerError(e instanceof AuthError ? e.code : "UNKNOWN");
      form.setValue("password", "");
    }
  });

  const errorText = (key?: string) => (key === "required" ? t("common.required") : key ? t(`auth.errors.${key}`) : undefined);

  return (
    <AuthLayout>
      <h1 className="text-[32px] leading-tight font-extrabold">{t("auth.welcome")}</h1>
      <p className="mt-1 text-muted">{t("auth.welcomeSub")}</p>

      {notice === "expired" ? <Alert tone="info" className="mt-5" title={t("auth.sessionExpired")} /> : null}
      {notice === "logout" ? <Alert tone="info" className="mt-5" title={t("auth.loggedOut")} /> : null}

      {bioFirst ? <div className="mt-6 grid gap-4">{bioBlock}{divider}</div> : null}

      <div role="radiogroup" aria-label={t("auth.accountType")} className="mt-6 grid grid-cols-3 gap-1.5 rounded-md bg-mist p-1.5">
        {LOGIN_ROLES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={role === r}
            onClick={() => selectRole(r)}
            className={cn(
              "min-h-12 rounded-sm px-1 text-[13px] font-bold transition-colors sm:text-sm",
              role === r ? "bg-primary text-white shadow-[var(--shadow-soft)]" : "text-ink hover:bg-ivory",
            )}
          >
            {t(`auth.roleTabs.${r}`)}
          </button>
        ))}
      </div>

      <form noValidate onSubmit={onSubmit} className="mt-6 grid gap-4">
        {serverError ? <Alert tone="error" title={t(`auth.errors.${serverError}`, { defaultValue: t("auth.errors.UNKNOWN") })} /> : null}

        <Field label={t(`auth.identifier.${role}`)} hint={t(`auth.identifierHint.${role}`) || undefined} error={errorText(errors.identifier?.message)} required>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              autoComplete="username"
              inputMode={role === "RESIDENT" ? "numeric" : "text"}
              dir={role === "RESIDENT" ? undefined : "ltr"}
              autoCapitalize="none"
              spellCheck={false}
              {...form.register("identifier")}
            />
          )}
        </Field>

        <Field label={t("auth.password")} error={errorText(errors.password?.message)} required>
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid} autoComplete="current-password" {...form.register("password")} />
          )}
        </Field>

        <div className="flex flex-wrap items-start justify-between gap-x-4">
          <Checkbox label={t("auth.remember")} hint={t("auth.rememberHint")} {...form.register("remember")} />
          <button type="button" onClick={() => setShowForgot((v) => !v)} aria-expanded={showForgot} className="min-h-11 text-sm text-primary underline underline-offset-4">
            {t("auth.forgot")}
          </button>
        </div>

        {showForgot ? (
          <div className="relative rounded-md bg-note p-4 pe-12 text-sm text-[#625c48]">
            <strong className="block text-ink">{t("auth.forgotTitle")}</strong>
            {t("auth.forgotBody")}
            <button type="button" onClick={() => setShowForgot(false)} aria-label={t("common.close")} className="absolute end-1 top-1 grid size-11 place-items-center">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : null}

        <Button type="submit" size="lg" block loading={isSubmitting}>
          {t("auth.submit")}
        </Button>
      </form>

      {showBio && !bioFirst ? <div className="mt-4">{bioBlock}</div> : null}

      {role === "RESIDENT" ? (
        <p className="mt-6 text-center text-sm text-muted">
          {t("auth.noAccount")}{" "}
          <Link to="/register" className="inline-flex min-h-11 items-center font-bold text-primary underline underline-offset-4">
            {t("auth.createAccount")}
          </Link>
        </p>
      ) : null}
    </AuthLayout>
  );
}
