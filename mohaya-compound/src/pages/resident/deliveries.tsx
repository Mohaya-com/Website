import { useTranslation } from "react-i18next";
import { Clock, Package } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate, formatDuration, formatTime } from "@/lib/datetime";
import { fetchResidentDeliveries, type ResidentDeliveryRow } from "@/features/deliveries/api";
import { DeliveryAlert } from "./dashboard";

function HistoryRow({ d }: { d: ResidentDeliveryRow }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <li className="flex items-start gap-3 border-b border-line py-3 last:border-0">
      <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-md bg-sage text-primary">
        <Package className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <strong className="truncate">{d.visitor_name}</strong>
          <span className="num text-xs text-muted">{formatDate(d.checked_in_at, lang)}</span>
        </div>
        <div className="num mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{t("residentDeliveries.entered", { time: formatTime(d.checked_in_at, lang) })}</span>
          {d.checked_out_at ? <span>{t("residentDeliveries.left", { time: formatTime(d.checked_out_at, lang) })}</span> : null}
          {d.duration_minutes !== null ? (
            <span className="inline-flex items-center gap-1"><Clock aria-hidden="true" className="size-3.5" />{t("residentDeliveries.duration", { duration: formatDuration(d.duration_minutes, lang) })}</span>
          ) : null}
        </div>
        <div className="mt-2">
          {d.response === "received" ? (
            <Badge tone="success">{t("residentDeliveries.received")}</Badge>
          ) : d.response === "not_mine" ? (
            <Badge tone="error">{t("residentDeliveries.notMine")}</Badge>
          ) : (
            <Badge tone="warning">{t("residentDeliveries.noResponse")}</Badge>
          )}
        </div>
      </div>
    </li>
  );
}

export default function ResidentDeliveriesPage() {
  const { t } = useTranslation();
  const q = useAsync(fetchResidentDeliveries, []);
  const rows = q.data ?? [];
  const active = rows.filter((d) => d.checked_out_at === null);
  const history = rows.filter((d) => d.checked_out_at !== null);

  return (
    <AppShell role="RESIDENT" title={t("residentDeliveries.title")}>
      <div className="mx-auto grid w-full max-w-[760px] grid-cols-1 gap-5">
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {active.length > 0 ? (
            <section aria-labelledby="active-h" className="grid gap-3">
              <h2 id="active-h" className="text-lg font-extrabold">{t("residentDeliveries.active")}</h2>
              {active.map((d) => <DeliveryAlert key={d.id} d={d} onDone={q.reload} />)}
            </section>
          ) : null}
          <section aria-labelledby="hist-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
            <h2 id="hist-h" className="text-lg font-extrabold">{t("residentDeliveries.history")}</h2>
            {history.length === 0 ? (
              <p className="mt-3 text-muted">{t("residentDeliveries.empty")}</p>
            ) : (
              <ul className="mt-1">{history.map((d) => <HistoryRow key={d.id} d={d} />)}</ul>
            )}
          </section>
        </QueryState>
      </div>
    </AppShell>
  );
}
