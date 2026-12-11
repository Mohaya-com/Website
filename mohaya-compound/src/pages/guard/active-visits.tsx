import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, CheckCircle2, DoorOpen, Search, TriangleAlert } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/query-state";
import { VisitTimer } from "@/components/visit-timer";
import { useSession } from "@/features/auth/session";
import { useAsync } from "@/hooks/use-async";
import { useNow } from "@/hooks/use-now";
import { useLanguage } from "@/hooks/use-language";
import { formatTime } from "@/lib/datetime";
import { toLatinDigits } from "@/lib/digits";
import { cn } from "@/lib/utils";
import { checkOutVisit, fetchGuardDashboard, type InsideVisit, type VisitKind } from "@/features/security/api";

type Filter = "all" | VisitKind;

function Row({ v, now, onDone }: { v: InsideVisit; now: number; onDone: (msg: string) => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function checkout() {
    setBusy(true);
    setError(null);
    try {
      const r = await checkOutVisit(v.id);
      onDone(t("guard.checkoutDone", { name: v.visitor_name, minutes: r.duration_minutes }));
    } catch (e) {
      if (e instanceof Error && e.message === "ALREADY_CHECKED_OUT") onDone("");
      else setError(t("auth.errors.NETWORK"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-ivory p-3 sm:flex-nowrap sm:p-4">
      <span aria-hidden="true" className="num grid size-14 shrink-0 place-items-center rounded-md bg-sage text-center leading-none text-primary">
        <span>
          <small className="block text-[10px] font-bold">{t(`guard.kind.${v.kind}`)}</small>
          <strong className="block text-xl">{v.villa_number}</strong>
        </span>
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <strong className="block truncate text-[17px]">{v.visitor_name}</strong>
        <span className="sr-only">{t("resident.villaLabel", { villa: v.villa_number })}</span>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <VisitTimer since={v.checked_in_at} now={now} warning={v.warning} escalation={v.escalation} />
          <span className="num">{t("visits.since", { time: formatTime(v.checked_in_at, lang) })}</span>
          {v.kind === "delivery" ? (
            v.confirmed === "received" ? (
              <span className="inline-flex items-center gap-1 font-bold text-success"><Check aria-hidden="true" className="size-3.5" />{t("guard.confirmed")}</span>
            ) : (
              <span className="inline-flex items-center gap-1 font-bold text-[#7a5416]"><TriangleAlert aria-hidden="true" className="size-3.5" />{t("visits.noConfirmation")}</span>
            )
          ) : null}
        </div>
        {error ? <p role="alert" className="mt-1 text-xs font-bold text-error">{error}</p> : null}
      </div>
      <Button size="lg" onClick={checkout} loading={busy} className="w-full sm:w-auto sm:min-w-36" aria-label={`${t("guard.checkout")} — ${v.visitor_name}`}>
        <DoorOpen aria-hidden="true" className="rtl:-scale-x-100" />
        {t("guard.checkout")}
      </Button>
    </li>
  );
}

/** Shared by /guard/checkout (search first) and /guard/inside (full list). */
export default function ActiveVisitsPage({ mode }: { mode: "checkout" | "inside" }) {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const now = useNow(30_000);
  const q = useAsync(() => fetchGuardDashboard(compoundId), [compoundId]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [toast, setToast] = useState<string | null>(null);

  const visits = useMemo(() => {
    const s = toLatinDigits(query).trim().toLowerCase();
    return (q.data?.inside ?? []).filter((v) =>
      (filter === "all" || v.kind === filter) &&
      (!s || v.villa_number.toLowerCase() === s || v.visitor_name.toLowerCase().includes(s)));
  }, [q.data, query, filter]);

  const filters: Filter[] = ["all", "delivery", "visitor", "maintenance"];
  const total = q.data?.inside.length ?? 0;

  return (
    <AppShell role="SECURITY_GUARD" title={mode === "checkout" ? t("visits.checkoutTitle") : t("visits.insideTitle")}>
      <div className="mx-auto grid w-full max-w-[860px] grid-cols-1 gap-4">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
          <Input
            type="search"
            aria-label={t("visits.searchLabel")}
            placeholder={t("visits.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-14 ps-11 text-lg"
            autoComplete="off"
            autoFocus={mode === "checkout"}
            enterKeyHint="search"
          />
        </div>

        <div role="group" aria-label={t("visits.filters.label")} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold",
                filter === f ? "border-primary bg-primary text-white" : "border-line bg-ivory text-ink",
              )}
            >
              {t(`visits.filters.${f}`)}
            </button>
          ))}
        </div>

        {toast ? (
          <p role="status" className="flex min-w-0 items-center gap-2 rounded-md bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">
            <CheckCircle2 aria-hidden="true" className="size-5 shrink-0" />
            {toast}
          </p>
        ) : null}

        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          <p className="num text-sm font-bold text-muted" aria-live="polite">{t("visits.count", { count: total })}</p>
          {total === 0 ? (
            <p className="rounded-md bg-mist p-4 text-muted">{t("guard.empty")}</p>
          ) : visits.length === 0 ? (
            <p className="rounded-md bg-mist p-4 text-muted">{t("visits.noMatch")}</p>
          ) : (
            <ul className="grid gap-2">
              {visits.map((v) => (
                <Row key={v.id} v={v} now={now} onDone={(msg) => { setToast(msg || null); void q.reload(); }} />
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">{t("guard.overdueNote")}</p>
        </QueryState>
      </div>
    </AppShell>
  );
}
