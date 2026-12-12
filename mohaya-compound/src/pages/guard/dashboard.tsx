import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Check, CheckCircle2, DoorOpen, Package, QrCode, ShieldAlert, Users, type LucideIcon } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { BiometricCard } from "@/features/passkey/ui";
import { Button } from "@/components/ui/button";
import { StatTile } from "@/components/ui/card";
import { QueryState } from "@/components/query-state";
import { VisitTimer } from "@/components/visit-timer";
import { useAsync } from "@/hooks/use-async";
import { useNow } from "@/hooks/use-now";
import { useLanguage } from "@/hooks/use-language";
import { formatTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { checkOutVisit, fetchGuardDashboard, updateAlert, type InsideVisit } from "@/features/security/api";

function BigAction({ to, icon: Icon, title, sub, primary }: { to: string; icon: LucideIcon; title: string; sub: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        "flex min-h-[120px] flex-col items-start justify-between gap-3 rounded-lg border p-4 transition-transform active:scale-[0.98] sm:min-h-[150px] sm:p-5",
        primary ? "border-primary bg-primary text-white hover:bg-primary-hover" : "border-line bg-ivory hover:border-[#9eaa91]",
      )}
    >
      <Icon aria-hidden="true" className="size-9" strokeWidth={1.6} />
      <span>
        <strong className="block text-lg leading-tight sm:text-xl">{title}</strong>
        <small className={cn("block text-[13px]", primary ? "text-[#cddbd0]" : "text-muted")}>{sub}</small>
      </span>
    </Link>
  );
}

function VisitRow({ v, now, onCheckedOut }: { v: InsideVisit; now: number; onCheckedOut: (name: string, minutes: number) => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    setBusy(true);
    setError(null);
    try {
      const r = await checkOutVisit(v.id);
      onCheckedOut(v.visitor_name, r.duration_minutes);
    } catch (e) {
      setError(e instanceof Error && e.message === "ALREADY_CHECKED_OUT" ? null : t("auth.errors.NETWORK"));
      if (e instanceof Error && e.message === "ALREADY_CHECKED_OUT") onCheckedOut(v.visitor_name, 0);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex items-center gap-3 border-b border-line py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className="truncate">{v.visitor_name}</strong>
          <span className="text-xs text-muted">{t(`guard.kind.${v.kind}`)} • {t("resident.villaLabel", { villa: v.villa_number })}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <VisitTimer since={v.checked_in_at} now={now} warning={v.warning} escalation={v.escalation} />
          <span className="num">{formatTime(v.checked_in_at, lang)}</span>
          {v.confirmed === "received" ? (
            <span className="inline-flex items-center gap-1 font-bold text-success"><Check aria-hidden="true" className="size-3.5" />{t("guard.confirmed")}</span>
          ) : null}
        </div>
        {error ? <p role="alert" className="mt-1 text-xs font-bold text-error">{error}</p> : null}
      </div>
      <Button size="md" onClick={checkout} loading={busy} className="min-w-28 shrink-0" aria-label={`${t("guard.checkout")} — ${v.visitor_name}`}>
        <DoorOpen aria-hidden="true" className="rtl:-scale-x-100" />
        {t("guard.checkout")}
      </Button>
    </li>
  );
}

export default function GuardDashboardPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchGuardDashboard(compoundId), [compoundId]);
  const now = useNow(15_000);
  const [toast, setToast] = useState<string | null>(null);

  const insideCount = q.data?.inside.length ?? 0;

  return (
    <AppShell role="SECURITY_GUARD" title={t("guard.title")}>
      <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
        <div className="grid min-w-0 grid-cols-1 gap-5">
          <div className="grid grid-cols-3 gap-2">
            <StatTile label={t("guard.stats.inside")} value={q.data ? insideCount : "–"} />
            <StatTile label={t("guard.stats.expected")} value={q.data?.expected_today ?? "–"} />
            <StatTile label={t("guard.stats.alerts")} value={q.data?.open_alerts.length ?? "–"} tone={q.data?.open_alerts.length ? "error" : "default"} />
          </div>
          <nav aria-label={t("guard.title")} className="grid grid-cols-2 gap-3">
            <BigAction to="/guard/delivery" icon={Package} title={t("guard.actions.delivery")} sub={t("guard.actions.deliverySub")} primary />
            <BigAction to="/guard/visitor" icon={QrCode} title={t("guard.actions.visitor")} sub={t("guard.actions.visitorSub")} primary />
            <BigAction to="/guard/checkout" icon={DoorOpen} title={t("guard.actions.checkout")} sub={t("guard.actions.checkoutSub")} />
            <BigAction to="/guard/inside" icon={Users} title={t("guard.actions.inside")} sub={t("guard.actions.insideSub")} />
          </nav>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-5">
          {toast ? (
            <p role="status" className="flex min-w-0 items-center gap-2 rounded-md bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">
              <CheckCircle2 aria-hidden="true" className="size-5" />
              {toast}
            </p>
          ) : null}

          <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
            {q.data && q.data.open_alerts.length > 0 ? (
              <section aria-labelledby="alerts-h" className="rounded-lg border border-[#ecc7c3] bg-error-soft/60 p-4">
                <h2 id="alerts-h" className="mb-2 flex items-center gap-2 font-bold">
                  <ShieldAlert aria-hidden="true" className="size-5 text-error" />
                  {t("guard.alertsTitle")}
                </h2>
                <ul className="grid gap-2">
                  {q.data.open_alerts.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 rounded-sm bg-ivory p-3">
                      <span className="text-sm">
                        <strong className="block">{t(`guard.alertKind.${a.kind}`)}</strong>
                        {a.villa_number ? <span className="text-xs text-muted">{t("resident.villaLabel", { villa: a.villa_number })}</span> : null}
                      </span>
                      <Button size="sm" variant="secondary" onClick={async () => { await updateAlert(a.id, "acknowledged"); void q.reload(); }}>
                        {t("guard.acknowledge")}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-labelledby="active-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
              <h2 id="active-h" className="flex items-center justify-between font-bold">
                {t("guard.activeTitle")}
                <span className="num rounded-full bg-mist px-2.5 text-sm">{insideCount}</span>
              </h2>
              {insideCount === 0 ? (
                <p className="py-6 text-center text-sm text-muted">{t("guard.empty")}</p>
              ) : (
                <ul className="mt-1">
                  {q.data?.inside.map((v) => (
                    <VisitRow
                      key={v.id}
                      v={v}
                      now={now}
                      onCheckedOut={(name, minutes) => {
                        setToast(t("guard.checkoutDone", { name, minutes }));
                        void q.reload();
                      }}
                    />
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-muted">{t("guard.overdueNote")}</p>
            </section>
          </QueryState>
          <BiometricCard />
        </div>
      </div>
    </AppShell>
  );
}
