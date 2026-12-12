import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Info, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/password-input";
import { PushCard } from "@/pages/notifications";
import { BiometricCard } from "@/features/passkey/ui";
import { useSession } from "@/features/auth/session";
import { AuthError, changePassword, savePreferredLanguage } from "@/features/auth/api";
import { changePasswordFormSchema, type ChangePasswordForm } from "@/features/auth/schemas";
import { useLanguage } from "@/hooks/use-language";
import { cn } from "@/lib/utils";

const card = "rounded-lg border border-line bg-ivory p-4 min-[380px]:p-5";

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line py-3 last:border-0">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-bold">{children}</dd>
    </div>
  );
}

function LanguageChoice() {
  const { t } = useTranslation();
  const { lang, setLanguage } = useLanguage();
  const opts = [{ v: "ar", label: "العربية" }, { v: "en", label: "English" }] as const;
  return (
    <fieldset>
      <legend className="text-sm font-bold">{t("profile.language")}</legend>
      <div className="mt-2 grid grid-cols-2 gap-1 rounded-md border border-line bg-paper p-1">
        {opts.map((o) => (
          <button key={o.v} type="button" aria-pressed={lang === o.v} lang={o.v}
            onClick={() => { void setLanguage(o.v); savePreferredLanguage(o.v).catch(() => {}); }}
            className={cn("min-h-11 rounded-sm font-bold", lang === o.v ? "bg-primary text-white" : "text-primary hover:bg-mist")}>
            {o.label}
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-muted">{t("profile.languageHint")}</p>
    </fieldset>
  );
}

function PasswordForm() {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<ChangePasswordForm>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const err = (m?: string) => (m ? t(`profile.errors.${m}`) : undefined);

  const onSubmit = form.handleSubmit(async (v) => {
    setDone(false);
    setServerError(null);
    try {
      await changePassword(v.currentPassword, v.newPassword);
      form.reset();
      setDone(true);
    } catch (e) {
      const code = e instanceof AuthError ? e.code : "UNKNOWN";
      if (code === "WRONG_PASSWORD") form.setError("currentPassword", { message: "WRONG_PASSWORD" }, { shouldFocus: true });
      else setServerError(code);
    }
  });

  return (
    <section aria-labelledby="pw-h" className={card}>
      <h2 id="pw-h" className="flex items-center gap-2 text-lg font-extrabold">
        <KeyRound aria-hidden="true" className="size-5 text-primary" />{t("profile.password")}
      </h2>
      <form onSubmit={onSubmit} className="mt-4 grid gap-4" noValidate>
        {done ? <Alert tone="info" title={t("profile.passwordChanged")} /> : null}
        {serverError ? <Alert tone="error" title={t(`profile.errors.${serverError}`, { defaultValue: t("profile.errors.UNKNOWN") })} /> : null}
        <Field label={t("profile.currentPassword")} error={err(errors.currentPassword?.message)} required>
          {({ id, describedBy, invalid }) => <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid} autoComplete="current-password" {...form.register("currentPassword")} />}
        </Field>
        <Field label={t("profile.newPassword")} hint={t("profile.passwordHint")} error={err(errors.newPassword?.message)} required>
          {({ id, describedBy, invalid }) => <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid} autoComplete="new-password" {...form.register("newPassword")} />}
        </Field>
        <Field label={t("profile.confirmPassword")} error={err(errors.confirmPassword?.message)} required>
          {({ id, describedBy, invalid }) => <PasswordInput id={id} aria-describedby={describedBy} aria-invalid={invalid} autoComplete="new-password" {...form.register("confirmPassword")} />}
        </Field>
        <Button type="submit" loading={isSubmitting} className="w-full sm:w-auto sm:justify-self-start">{t("profile.savePassword")}</Button>
      </form>
    </section>
  );
}

export default function ResidentProfilePage() {
  const { t } = useTranslation();
  const { state, membership, signOut } = useSession();
  if (state.status !== "signed-in") return null;
  const p = state.context.profile;
  const villa = membership?.villa_number ?? "";

  return (
    <AppShell role="RESIDENT" title={t("profile.title")}>
      <div className="mx-auto grid w-full max-w-[1040px] grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:items-start">
        <div className="grid gap-5">
          <section aria-labelledby="me-h" className={cn(card, "flex items-center gap-4")}>
            <span aria-hidden="true" className="grid size-16 shrink-0 place-items-center rounded-full bg-primary text-xl font-extrabold text-white">
              {initials(p.full_name)}
            </span>
            <div className="min-w-0">
              <h2 id="me-h" className="truncate text-xl font-extrabold">{p.full_name}</h2>
              <p className="num text-sm text-muted">{t("profile.roleResident")} · {t("profile.villa", { villa })}</p>
              <Badge tone="success" className="mt-2">{t("profile.active")}</Badge>
            </div>
          </section>

          <section aria-labelledby="det-h" className={card}>
            <h2 id="det-h" className="text-lg font-extrabold">{t("profile.details")}</h2>
            <dl className="mt-1">
              <Row label={t("profile.fullName")}>{p.full_name}</Row>
              <Row label={t("profile.villaNumber")}><span className="num">{villa}</span></Row>
              <Row label={t("profile.mobile")}>{p.mobile ? <span className="num" dir="ltr">{p.mobile.replace(/^\+966(\d)(\d{2})(\d{3})(\d{3})$/, "+966 $1$2 $3 $4")}</span> : <span className="text-muted">{t("profile.notSet")}</span>}</Row>
              <Row label={t("profile.idNumber")}>{p.national_id_last4 ? <span className="num" dir="ltr">•••• {p.national_id_last4}</span> : <span className="text-muted">{t("profile.notSet")}</span>}</Row>
            </dl>
            <p className="mt-3 flex gap-2 rounded-md bg-sage p-3 text-sm">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />{t("profile.detailsNote")}
            </p>
          </section>

          <section aria-labelledby="pref-h" className={cn(card, "grid gap-4")}>
            <h2 id="pref-h" className="text-lg font-extrabold">{t("profile.preferences")}</h2>
            <LanguageChoice />
            <PushCard />
          </section>
        </div>

        <div className="grid gap-5">
          <BiometricCard />
          <PasswordForm />
          <nav aria-label={t("profile.more")} className={cn(card, "grid gap-1 p-2 min-[380px]:p-2")}>
            <Link to="/privacy" className="flex min-h-14 items-center gap-3 rounded-md px-3 hover:bg-mist">
              <ShieldCheck aria-hidden="true" className="size-5 text-primary" />
              <span className="min-w-0 flex-1">
                <strong className="block">{t("profile.privacy")}</strong>
                <span className="block text-sm text-muted">{t("profile.privacyBody")}</span>
              </span>
              <ChevronLeft aria-hidden="true" className="size-5 text-muted ltr:rotate-180" />
            </Link>
          </nav>
          <Button variant="quiet" onClick={() => void signOut()} className="w-full text-error">
            <LogOut aria-hidden="true" />{t("profile.signOut")}
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
