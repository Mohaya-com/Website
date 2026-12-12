import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { fetchMyRequests, type MaintenanceSummary } from "@/features/maintenance/api";
import { CategoryTile, PriorityBadge, StatusBadge } from "@/features/maintenance/ui";

const CLOSED = new Set(["closed", "cancelled", "resident_confirmed"]);

function RequestRow({ r }: { r: MaintenanceSummary }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const Chevron = lang === "ar" ? ChevronLeft : ChevronRight;
  return (
    <li>
      <Link to={`/resident/requests/${r.id}`} className="flex min-h-16 items-center gap-3 border-b border-line py-3 last:border-0 hover:bg-mist/40 focus-visible:outline-2 focus-visible:outline-focus">
        <CategoryTile code={r.category} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <strong>{t(`maintenance.categories.${r.category}`)}</strong>
            <StatusBadge status={r.status} />
            <PriorityBadge priority={r.priority} />
          </span>
          <span className="mt-0.5 block truncate text-sm text-muted">{r.description}</span>
          <span className="num mt-0.5 block text-xs text-muted">
            {t("maintenance.reference", { ref: r.reference })} • {formatDateTime(r.scheduled_at ?? r.created_at, lang)}
          </span>
        </span>
        <Chevron aria-hidden="true" className="size-5 shrink-0 text-muted" />
      </Link>
    </li>
  );
}

export default function ResidentRequestsPage() {
  const { t } = useTranslation();
  const q = useAsync(fetchMyRequests, []);
  const open = q.data?.filter((r) => !CLOSED.has(r.status)) ?? [];
  const closed = q.data?.filter((r) => CLOSED.has(r.status)) ?? [];
  return (
    <AppShell role="RESIDENT" title={t("maintenance.title")}>
      <div className="mx-auto grid w-full max-w-[760px] grid-cols-1 gap-5">
        <Button size="lg" asChild className="w-full sm:w-auto sm:justify-self-start">
          <Link to="/resident/requests/new"><Plus aria-hidden="true" />{t("maintenance.new")}</Link>
        </Button>
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          <section aria-labelledby="open-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
            <h2 id="open-h" className="text-lg font-extrabold">{t("maintenance.open")}</h2>
            {open.length ? <ul className="mt-1">{open.map((r) => <RequestRow key={r.id} r={r} />)}</ul> : <p className="mt-3 text-muted">{t("maintenance.empty")}</p>}
          </section>
          {closed.length ? (
            <section aria-labelledby="closed-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
              <h2 id="closed-h" className="text-lg font-extrabold">{t("maintenance.closed")}</h2>
              <ul className="mt-1">{closed.map((r) => <RequestRow key={r.id} r={r} />)}</ul>
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
