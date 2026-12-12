import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { fetchAdminRequests, type MaintenanceSummary } from "@/features/maintenance/api";
import { CategoryTile, PriorityBadge, StatusBadge } from "@/features/maintenance/ui";

const FILTERS = ["active", "new", "urgent", "overdue", "done", "all"] as const;

function Overdue({ r }: { r: MaintenanceSummary }) {
  const { t } = useTranslation();
  return r.overdue ? (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-error"><AlertTriangle aria-hidden="true" className="size-3.5" />{t("maintenance.overdue")}</span>
  ) : null;
}

export default function AdminMaintenancePage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("active");
  const q = useAsync(() => fetchAdminRequests(compoundId, filter), [compoundId, filter]);

  return (
    <AppShell role="ADMIN" title={t("maintenance.admin.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <div role="group" aria-label={t("maintenance.admin.filterLabel")} className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={cn("min-h-11 rounded-full border px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-focus",
                filter === f ? "border-primary bg-primary text-white" : "border-line bg-ivory text-ink hover:border-primary/40")}>
              {t(`maintenance.admin.filters.${f}`)}
            </button>
          ))}
        </div>

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              <p className="num border-b border-line px-4 py-3 text-sm text-muted">{t("maintenance.admin.count", { count: q.data.length })}</p>
              {q.data.length === 0 ? <p className="p-4 text-muted">{t("maintenance.admin.empty")}</p> : null}

              {/* Cards below xl */}
              <ul className="xl:hidden">
                {q.data.map((r) => (
                  <li key={r.id}>
                    <Link to={`/admin/maintenance/${r.id}`} className="flex gap-3 border-b border-line p-4 last:border-0 hover:bg-mist/40 focus-visible:outline-2 focus-visible:outline-focus">
                      <CategoryTile code={r.category} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <strong className="num">{t("maintenance.villa", { villa: r.villa_number })}</strong>
                          <StatusBadge status={r.status} /><PriorityBadge priority={r.priority} />
                        </span>
                        <span className="mt-0.5 block truncate text-sm">{t(`maintenance.categories.${r.category}`)} — {r.description}</span>
                        <span className="num mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">{r.reference} • {formatDateTime(r.created_at, lang)} <Overdue r={r} /></span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>

              {/* Table from xl */}
              {q.data.length ? (
                <table className="hidden w-full text-sm xl:table">
                  <thead className="text-start text-xs text-muted">
                    <tr className="border-b border-line">
                      {(["ref", "villa", "service", "priority", "status", "age"] as const).map((c) => (
                        <th key={c} scope="col" className="px-4 py-2.5 text-start font-bold">{t(`maintenance.admin.columns.${c}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.map((r) => (
                      <tr key={r.id} className="border-b border-line last:border-0 hover:bg-mist/40">
                        <td className="num px-4 py-1"><Link to={`/admin/maintenance/${r.id}`} className="inline-flex min-h-11 items-center font-bold text-primary underline-offset-2 hover:underline">{r.reference}</Link></td>
                        <td className="num px-4 py-3 font-bold">{r.villa_number}</td>
                        <td className="px-4 py-3">
                          <span className="block font-bold">{t(`maintenance.categories.${r.category}`)}</span>
                          <span className="block max-w-[28ch] truncate text-xs text-muted">{r.description}</span>
                        </td>
                        <td className="px-4 py-3"><PriorityBadge priority={r.priority} />{r.priority === "normal" ? <span className="text-muted">{t("maintenance.priorities.normal")}</span> : null}</td>
                        <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                        <td className="num px-4 py-3 text-muted"><span className="block">{formatDateTime(r.created_at, lang)}</span><Overdue r={r} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
