import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { fetchAlerts, updateAlert, type AlertRow } from "@/features/reports/api";
import { Chips, DateRangeBar, ExportButton, Pager, useRange } from "@/features/reports/ui";

const LIMIT = 20;
type Tab = "open" | "acknowledged" | "resolved" | "all";
const TONE = { open: "error", acknowledged: "warning", resolved: "success" } as const;

function AlertItem({ a, onChanged }: { a: AlertRow; onChanged: () => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);
  async function act(status: "acknowledged" | "resolved") {
    setBusy(status);
    setError(false);
    try { await updateAlert(a.id, status); onChanged(); } catch { setError(true); } finally { setBusy(null); }
  }
  return (
    <li className={cn("flex flex-wrap items-start gap-3 border-b border-line p-4 last:border-0", a.status === "open" && "bg-error-soft/25")}>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-md", a.status === "open" ? "bg-error-soft text-error" : "bg-mist text-muted")}>
        <ShieldAlert aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex flex-wrap items-center gap-2">
          <strong>{t(`reports.alerts.kinds.${a.kind}`)}</strong>
          <Badge tone={TONE[a.status]}>{t(`reports.alerts.status.${a.status}`)}</Badge>
        </p>
        <p className="num mt-0.5 text-sm">
          {a.villa_number ? t("reports.alerts.villa", { villa: a.villa_number }) : null}
          {a.visitor_name && a.visit_kind ? <> · {t("reports.alerts.visit", { kind: t(`reports.kinds.${a.visit_kind}`), name: a.visitor_name })}</> : null}
        </p>
        <p className="num mt-0.5 text-xs text-muted">
          {formatDateTime(a.created_at, lang)}
          {a.status === "resolved" && a.resolved_by_name ? ` • ${t("reports.alerts.resolvedBy", { name: a.resolved_by_name })}` : ""}
        </p>
        {error ? <p role="alert" className="mt-1 text-sm font-bold text-error">{t("reports.export.failed")}</p> : null}
      </div>
      {a.status !== "resolved" ? (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {a.status === "open" ? <Button size="sm" variant="quiet" loading={busy === "acknowledged"} disabled={!!busy} onClick={() => act("acknowledged")} className="flex-1 sm:flex-none">{t("reports.alerts.acknowledge")}</Button> : null}
          <Button size="sm" loading={busy === "resolved"} disabled={!!busy} onClick={() => act("resolved")} className="flex-1 sm:flex-none">{t("reports.alerts.resolve")}</Button>
        </div>
      ) : null}
    </li>
  );
}

export default function AdminAlertsPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const { preset, range, setPreset, setRange } = useRange("30d");
  const [tab, setTab] = useState<Tab>("open");
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [range.from, range.to, tab]);
  const q = useAsync(() => fetchAlerts(compoundId, range, tab === "all" ? null : tab, LIMIT, offset), [compoundId, range.from, range.to, tab, offset]);

  return (
    <AppShell role="ADMIN" title={t("reports.alerts.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <DateRangeBar preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Chips label={t("reports.log.filterLabel")} value={tab} onChange={setTab}
            options={(["open", "acknowledged", "resolved", "all"] as const).map((s) => ({ value: s, label: t(`reports.alerts.tabs.${s}`) }))} />
          <ExportButton compoundId={compoundId} dataset="alerts" range={range} />
        </div>
        <p className="text-sm text-muted">{t("reports.alerts.reviewNote")}</p>
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              <p className="num border-b border-line px-4 py-3 text-sm font-bold" aria-live="polite">{t("reports.alerts.openCount", { count: q.data.open })}</p>
              {q.data.items.length === 0 ? <p className="p-4 text-muted">{t("reports.alerts.empty")}</p> : (
                <ul>{q.data.items.map((a) => <AlertItem key={a.id} a={a} onChanged={q.reload} />)}</ul>
              )}
              <Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
