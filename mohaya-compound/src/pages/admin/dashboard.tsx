import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, CheckCircle2, X } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { fetchAdminDashboard, reviewRegistration, type AdminDashboard } from "@/features/admin/api";

type KpiKey = Exclude<keyof AdminDashboard, "pending_list" | "open_alerts">;

const GROUPS: { key: "community" | "access" | "maintenance"; kpis: { k: KpiKey; tone?: (v: number) => "warning" | "error" | undefined }[] }[] = [
  {
    key: "community",
    kpis: [
      { k: "total_villas" }, { k: "registered_villas" }, { k: "active_residents" },
      { k: "pending_registrations", tone: (v) => (v > 0 ? "warning" : undefined) },
    ],
  },
  {
    key: "access",
    kpis: [
      { k: "visitors_today" }, { k: "deliveries_today" }, { k: "inside_now" },
      { k: "overdue_now", tone: (v) => (v > 0 ? "error" : undefined) }, { k: "avg_delivery_minutes" },
    ],
  },
  {
    key: "maintenance",
    kpis: [
      { k: "open_maintenance" }, { k: "completed_maintenance" },
      { k: "urgent_maintenance", tone: (v) => (v > 0 ? "error" : undefined) }, { k: "satisfaction" },
    ],
  },
];

function Kpi({ label, value, tone }: { label: string; value: number | null; tone?: "warning" | "error" }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-md border border-line bg-ivory p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={cn("num mt-1 text-[28px] leading-none font-extrabold", tone === "warning" && "text-warning", tone === "error" && "text-error")}>
        {value ?? t("admin.noData")}
      </p>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchAdminDashboard(compoundId), [compoundId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function review(id: string, villa: string, approve: boolean) {
    setBusy(id + approve);
    setError(null);
    try {
      await reviewRegistration(id, approve);
      setMessage(t(approve ? "admin.approved" : "admin.rejected", { villa }));
      void q.reload();
    } catch (e) {
      setError(e instanceof Error ? t(`register.errors.${e.message}`, { defaultValue: t("auth.errors.UNKNOWN") }) : t("auth.errors.UNKNOWN"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell role="ADMIN" title={t("admin.title")} unread={q.data?.pending_registrations ?? 0}>
      <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
        {q.data ? (
          <div className="grid gap-8 2xl:grid-cols-[minmax(0,1fr)_420px] 2xl:items-start">
            <div className="grid gap-7">
              {GROUPS.map((g) => (
                <section key={g.key} aria-labelledby={`kpi-${g.key}`}>
                  <h2 id={`kpi-${g.key}`} className="mb-3 text-sm font-bold tracking-wide text-muted">{t(`admin.groups.${g.key}`)}</h2>
                  <div className={cn("grid grid-cols-2 gap-2.5 sm:grid-cols-3", g.kpis.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
                    {g.kpis.map(({ k, tone }) => {
                      const v = q.data![k] as number | null;
                      return <Kpi key={k} label={t(`admin.kpis.${k}`)} value={v} tone={v != null ? tone?.(v) : undefined} />;
                    })}
                  </div>
                </section>
              ))}
            </div>

            <section aria-labelledby="pending-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
              <h2 id="pending-h" className="flex items-center justify-between font-bold">
                {t("admin.pendingTitle")}
                <span className="num rounded-full bg-warning-soft px-2.5 text-sm">{q.data.pending_list.length}</span>
              </h2>
              {message ? (
                <p role="status" className="mt-3 flex items-center gap-2 rounded-sm bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">
                  <CheckCircle2 aria-hidden="true" className="size-4" />{message}
                </p>
              ) : null}
              {error ? <p role="alert" className="mt-3 rounded-sm bg-error-soft p-3 text-sm font-bold text-error">{error}</p> : null}
              {q.data.pending_list.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted">{t("admin.pendingEmpty")}</p>
              ) : (
                <ul className="mt-2">
                  {q.data.pending_list.map((r) => (
                    <li key={r.id} className="grid gap-3 border-b border-line py-3 last:border-0 sm:flex sm:items-center">
                      <div className="min-w-0 flex-1">
                        <strong className="block">{t("resident.villaLabel", { villa: r.villa_number })} — {r.full_name}</strong>
                        <small className="block text-xs text-muted">
                          <span dir="ltr" className="num">{r.mobile}</span> • {t("admin.submitted", { date: formatDateTime(r.submitted_at, lang) })}
                        </small>
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => review(r.id, r.villa_number, true)} loading={busy === r.id + true} disabled={busy !== null}>
                          <Check aria-hidden="true" />{t("admin.approve")}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => review(r.id, r.villa_number, false)} loading={busy === r.id + false} disabled={busy !== null}>
                          <X aria-hidden="true" />{t("admin.reject")}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </QueryState>
    </AppShell>
  );
}
