import { useState } from "react";
import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { CircleCheck } from "lucide-react";
import { AuthLayout } from "@/layouts/auth-layout";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert } from "@/components/ui/alert";
import { PasswordInput } from "@/components/password-input";
import { cn } from "@/lib/utils";
import { AuthError, registerResident } from "@/features/auth/api";
import { registerFormSchema, type RegisterForm } from "@/features/auth/schemas";

function Steps({ current }: { current: 0 | 1 | 2 }) {
  const { t } = useTranslation();
  const steps = [t("register.steps.submitted"), t("register.steps.review"), t("register.steps.active")];
  return (
    <ol aria-label={t("register.steps.label")} className="mt-5 grid grid-cols-3 gap-2">
      {steps.map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined} className="grid gap-1.5">
          <span className={cn("h-1 rounded-full", i <= current ? "bg-primary" : "bg-line")} />
          <span className={cn("text-xs", i === current ? "font-bold text-ink" : "text-muted")}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

export default function RegisterPage() {
  const { t } = useTranslation();
  const [serverError, setServerError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const form = useForm<RegisterForm>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { villaNumber: "", fullName: "", mobile: "", nationalId: "", password: "", confirmPassword: "", consent: false as unknown as true },
  });
  const { errors, isSubmitting } = form.formState;
  const err = (m?: string) => (m ? t(`register.errors.${m}`) : undefined);

  const onSubmit = form.handleSubmit(async (v) => {
    setServerError(null);
    try {
      await registerResident({
        villaNumber: v.villaNumber, fullName: v.fullName, mobile: v.mobile, nationalId: v.nationalId,
        password: v.password, confirmPassword: v.confirmPassword,
      });
      setDone(true);
    } catch (e) {
      const code = e instanceof AuthError ? e.code : "REGISTRATION_FAILED";
      setServerError(code);
    }
  });

  if (done) {
    return (
      <AuthLayout>
        <CircleCheck aria-hidden="true" className="size-12 text-success" strokeWidth={1.5} />
        <h1 className="mt-4 text-[28px] leading-tight font-extrabold">{t("register.successTitle")}</h1>
        <Steps current={1} />
        <p role="status" className="mt-5 text-muted">{t("register.successBody")}</p>
        <Button asChild size="lg" block className="mt-6">
          <Link to="/login?role=resident">{t("register.backToLogin")}</Link>
        </Button>
      </AuthLayout>
    );
  }

  const serverMessage = serverError
    ? t(`register.errors.${serverError}`, { defaultValue: t(`auth.errors.${serverError}`, { defaultValue: t("register.errors.REGISTRATION_FAILED") }) })
    : null;

  return (
    <AuthLayout wide>
      <h1 className="text-[30px] leading-tight font-extrabold">{t("register.title")}</h1>
      <p className="mt-1 text-muted">{t("register.subtitle")}</p>
      <Steps current={0} />

      <form noValidate onSubmit={onSubmit} className="mt-6 grid gap-x-3 gap-y-4 sm:grid-cols-2">
        {serverMessage ? <Alert tone="error" className="sm:col-span-2" title={serverMessage} /> : null}

        <Field label={t("register.villaNumber")} error={err(errors.villaNumber?.message)} required>
          {({ id, describedBy, invalid }) => (
            <Input id={id} inputMode="numeric" autoComplete="off" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("villaNumber")} />
          )}
        </Field>
        <Field label={t("register.fullName")} hint={t("register.fullNameHint")} error={err(errors.fullName?.message)} required>
          {({ id, describedBy, invalid }) => (
            <Input id={id} autoComplete="name" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("fullName")} />
          )}
        </Field>
        <Field label={t("register.mobile")} hint={t("register.mobileHint")} error={err(errors.mobile?.message)} required>
          {({ id, describedBy, invalid }) => (
            <Input id={id} type="tel" inputMode="tel" dir="ltr" autoComplete="tel" className="text-start rtl:text-end" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("mobile")} />
          )}
        </Field>
        <Field label={t("register.nationalId")} hint={t("register.nationalIdHint")} error={err(errors.nationalId?.message)} required>
          {({ id, describedBy, invalid }) => (
            <Input id={id} inputMode="numeric" autoComplete="off" dir="ltr" className="text-start rtl:text-end" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("nationalId")} />
          )}
        </Field>
        <Field label={t("register.password")} hint={t("register.passwordHint")} error={err(errors.password?.message)} required>
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("password")} />
          )}
        </Field>
        <Field label={t("register.confirmPassword")} error={err(errors.confirmPassword?.message)} required>
          {({ id, describedBy, invalid }) => (
            <PasswordInput id={id} autoComplete="new-password" aria-describedby={describedBy} aria-invalid={invalid} {...form.register("confirmPassword")} />
          )}
        </Field>

        <div className="sm:col-span-2">
          <Checkbox
            label={
              <>
                {t("register.consent")}{" "}
                <Link to="/privacy" className="font-bold text-primary underline underline-offset-4">{t("register.privacyLink")}</Link>
              </>
            }
            aria-invalid={Boolean(errors.consent)}
            {...form.register("consent")}
          />
          {errors.consent ? <p role="alert" className="text-xs font-bold text-error">{err(errors.consent.message)}</p> : null}
        </div>

        <Button type="submit" size="lg" block loading={isSubmitting} className="sm:col-span-2">
          {t("register.submit")}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted">
        {t("register.haveAccount")}{" "}
        <Link to="/login?role=resident" className="inline-flex min-h-11 min-w-11 justify-center items-center font-bold text-primary underline underline-offset-4">
          {t("common.login")}
        </Link>
      </p>
    </AuthLayout>
  );
}
