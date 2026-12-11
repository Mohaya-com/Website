import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { KeyRound } from "lucide-react";
import { AuthLayout } from "@/layouts/auth-layout";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { PageLoader } from "@/components/page-loader";
import { supabase } from "@/services/supabase";
import { mfaCodeSchema } from "@/features/auth/schemas";
import { useSession } from "@/features/auth/session";

type Mode = { kind: "loading" } | { kind: "verify"; factorId: string } | { kind: "enroll"; factorId: string; qr: string; secret: string };

/** Admin two-step verification (TOTP): enrol on first login, verify on every login. */
export default function MfaPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state, refresh } = useSession();
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.status !== "signed-in") return;
    let cancelled = false;
    (async () => {
      const { data, error: e } = await supabase().auth.mfa.listFactors();
      if (cancelled) return;
      if (e) return setError("UNKNOWN");
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) return setMode({ kind: "verify", factorId: verified.id });
      // Remove stale unverified factors, then enrol a new one.
      for (const f of data.all.filter((f) => f.status === "unverified")) await supabase().auth.mfa.unenroll({ factorId: f.id });
      const enrolled = await supabase().auth.mfa.enroll({ factorType: "totp", friendlyName: `Mohaya ${new Date().toISOString().slice(0, 10)}` });
      if (cancelled) return;
      if (enrolled.error) return setError("UNKNOWN");
      setMode({ kind: "enroll", factorId: enrolled.data.id, qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret });
    })();
    return () => {
      cancelled = true;
    };
  }, [state.status]);

  if (state.status === "loading") return <PageLoader />;
  if (state.status === "signed-out") return <Navigate to="/login?role=admin" replace />;
  if (state.context.aal === "aal2") return <Navigate to="/admin" replace />;

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (mode.kind === "loading") return;
    const parsed = mfaCodeSchema.safeParse({ code });
    if (!parsed.success) return setError("mfaCodeInvalid");
    setBusy(true);
    setError(null);
    const { error: e2 } = await supabase().auth.mfa.challengeAndVerify({ factorId: mode.factorId, code: parsed.data.code });
    setBusy(false);
    if (e2) {
      setCode("");
      return setError("MFA_FAILED");
    }
    await refresh();
    navigate("/admin", { replace: true });
  }

  return (
    <AuthLayout>
      <KeyRound aria-hidden="true" className="size-10 text-primary" strokeWidth={1.6} />
      <h1 className="mt-3 text-[28px] leading-tight font-extrabold">{mode.kind === "enroll" ? t("auth.mfaEnrollTitle") : t("auth.mfaTitle")}</h1>
      <p className="mt-1 text-muted">{mode.kind === "enroll" ? t("auth.mfaEnrollBody") : t("auth.mfaBody")}</p>

      {mode.kind === "loading" && !error ? <PageLoader /> : null}

      {mode.kind === "enroll" ? (
        <div className="mt-5 grid justify-items-center gap-3 rounded-lg border border-line bg-ivory p-5">
          <img src={mode.qr} alt="" width={180} height={180} className="size-[180px]" />
          <p className="text-xs text-muted">{t("auth.mfaSecret")}</p>
          <code dir="ltr" className="num rounded-sm bg-mist px-3 py-1.5 text-sm break-all select-all">{mode.secret}</code>
        </div>
      ) : null}

      {mode.kind !== "loading" ? (
        <form noValidate onSubmit={verify} className="mt-6 grid gap-4">
          {error ? <Alert tone="error" title={t(`auth.errors.${error}`)} /> : null}
          <Field label={t("auth.mfaCode")} required>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                dir="ltr"
                className="num text-center text-2xl tracking-[0.4em]"
                aria-describedby={describedBy}
                aria-invalid={invalid}
              />
            )}
          </Field>
          <Button type="submit" size="lg" block loading={busy}>{t("auth.mfaVerify")}</Button>
        </form>
      ) : null}
    </AuthLayout>
  );
}
