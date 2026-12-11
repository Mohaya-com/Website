import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Search } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime, formatDuration, formatTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { fetchVisits, type VisitFilter, type VisitKind, type VisitRow } from "@/features/reports/api";
import { Chips, DateRangeBar, ExportButton, Pager, useRange } from "@/features/reports/ui";

const LIMIT = 25;

function StatusCell({ v }: { v: VisitRow }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone={v.status === "inside" ? "success" : "neutral"}>{v.status === "inside" ? t("reports.log.inside") : t("reports.log.left")}</Badge>
      {v.overdue ? <span className="inline-flex items-center gap-1 text-xs font-bold text-error"><AlertTriangle aria-hidden="true" className="size-3.5" />{t("reports.log.overdueTag")}</span> : null}
      <span className="num text-xs text-muted">
        {v.status === "inside" ? t("reports.log.insideFor", { duration: formatDuration(v.minutes, lang) }) : t("reports.log.stayed", { duration: formatDuration(v.minutes, lang) })}
      </span>
    </span>
  );
}

function Response({ v }: { v: VisitRow }) {
  const { t } = useTranslation();
  if (v.kind !== "delivery") return null;
  return v.response === "received" ? <Badge tone="success">{t("reports.log.received")}</Badge>
    : v.response === "not_mine" ? <Badge tone="error">{t("reports.log.notMine")}</Badge>
    : <Badge tone="warning">{t("reports.log.noResponse")}</Badge>;
}

export default function VisitLogPage({ mode }: { mode: "visitors" | "deliveries" }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const { preset, range, setPreset, setRange } = useRange("7d");
  const [kind, setKind] = useState<"all" | VisitKind>(mode === "deliveries" ? "delivery" : "all");
  const [filter, setFilter] = useState<"all" | VisitFilter>("all");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => { const h = setTimeout(() => setDebounced(search), 300); return () => clearTimeout(h); }, [search]);
  useEffect(() => setOffset(0), [range.from, range.to, kind, filter, debounced]);

  // The visitor log shows guests and technicians; "all" there means everything except deliveries.
  const kinds: VisitKind[] = mode === "deliveries" ? ["delivery"] : kind === "all" ? ["visitor", "maintenance"] : [kind];
  const q = useAsync(async () => {
    const page = await fetchVisits(compoundId, range, { kinds, filter: filter === "all" ? null : filter, search: debounced, limit: LIMIT, offset });
    return page;
  }, [compoundId, range.from, range.to, kinds.join(), filter, debounced, offset]);
  const items = q.data?.items ?? [];

  const filters: ("all" | VisitFilter)[] = mode === "deliveries" ? ["all", "inside", "exited", "overdue", "unconfirmed"] : ["all", "inside", "exited", "overdue"];
  const title = mode === "deliveries" ? t("reports.log.deliveriesTitle") : t("reports.log.visitorsTitle");

  return (
    <AppShell role="ADMIN" title={title}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <DateRangeBar preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} />
        <div className="flex flex-wrap items-end gap-3">
          <label className="relative min-w-0 flex-1 basis-64">
            <span className="sr-only">{t("reports.log.search")}</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("reports.log.search")} className="ps-11" />
          </label>
          <ExportButton compoundId={compoundId} dataset="visits" range={range} filters={{ kinds: kinds.join(",") }} />
        </div>
        {mode === "visitors" ? (
          <Chips label={t("reports.columns.kind")} value={kind} onChange={setKind}
            options={[{ value: "all", label: t("reports.log.all") }, { value: "visitor", label: t("reports.log.guests") }, { value: "maintenance", label: t("reports.log.technicians") }]} />
        ) : null}
        <Chips label={t("reports.log.filterLabel")} value={filter} onChange={setFilter}
          options={filters.map((f) => ({ value: f, label: f === "all" ? t("reports.log.all") : t(`reports.log.filters.${f}`) }))} />

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              <p className="num border-b border-line px-4 py-3 text-sm text-muted" aria-live="polite">{t("reports.log.count", { count: q.data.total })}</p>
              {items.length === 0 ? <p className="p-4 text-muted">{t("reports.log.empty")}</p> : null}

              <ul className="xl:hidden">
                {items.map((v) => (
                  <li key={v.id} className={cn("grid gap-1 border-b border-line p-4 last:border-0", v.overdue && "bg-error-soft/30")}>
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="min-w-0 truncate">{v.visitor_name}</strong>
                      <span className="num text-sm font-bold text-muted">{t("reports.alerts.villa", { villa: v.villa_number })}</span>
                      {mode === "visitors" ? <Badge tone="neutral">{t(`reports.kinds.${v.kind}`)}</Badge> : null}
                      <Response v={v} />
                    </span>
                    <span className="num text-xs text-muted">
                      {formatDateTime(v.checked_in_at, lang)}{v.checked_out_at ? ` → ${formatTime(v.checked_out_at, lang)}` : ""}
                      {v.guard_name ? ` • ${t("reports.log.byGuard", { name: v.guard_name })}` : ""}
                    </span>
                    <StatusCell v={v} />
                  </li>
                ))}
              </ul>

              {items.length ? (
                <table className="hidden w-full text-sm xl:table">
                  <thead>
                    <tr className="border-b border-line text-xs text-muted">
                      {(["name", "villa", ...(mode === "visitors" ? ["type"] : []), "entry", "exit", "status", "guard"] as const).map((c) => (
                        <th key={c} scope="col" className="px-4 py-2.5 text-start font-bold">{t(`reports.log.columns.${c}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((v) => (
                      <tr key={v.id} className={cn("border-b border-line last:border-0", v.overdue && "bg-error-soft/30")}>
                        <td className="px-4 py-3"><span className="font-bold">{v.visitor_name}</span> <Response v={v} /></td>
                        <td className="num px-4 py-3 font-bold">{v.villa_number}</td>
                        {mode === "visitors" ? <td className="px-4 py-3">{t(`reports.kinds.${v.kind}`)}</td> : null}
                        <td className="num px-4 py-3">{formatDateTime(v.checked_in_at, lang)}</td>
                        <td className="num px-4 py-3">{v.checked_out_at ? formatTime(v.checked_out_at, lang) : "—"}</td>
                        <td className="px-4 py-3"><StatusCell v={v} /></td>
                        <td className="px-4 py-3 text-muted">{v.guard_name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
