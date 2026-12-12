import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDate } from "@/lib/datetime";
import { useSession } from "@/features/auth/session";
import { Chips, Pager } from "@/features/reports/ui";
import { fetchResidents, setAccountStatus, type ResidentFilter, type ResidentRow } from "@/features/management/api";
import { errorText, Mobile, ReasonForm, SearchBox, useDebounced } from "@/features/management/ui";

const LIMIT = 20;

function ResidentItem({ r, onChanged }: { r: ResidentRow; onChanged: (msg: string) => void }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspend = r.status === "active";
  async function run(reason: string) {
    setBusy(true);
    setError(null);
    try {
      await setAccountStatus(r.profile_id, suspend ? "suspended" : "active", reason);
      setConfirm(false);
      onChanged(t(suspend ? "manage.residents.suspendedMsg" : "manage.residents.reactivatedMsg", { name: r.full_name }));
    } catch (err) { setError(errorText(t, err)); } finally { setBusy(false); }
  }
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-line p-4 last:border-0">
      <span className="num grid size-11 shrink-0 place-items-center rounded-md bg-sage font-extrabold text-primary" aria-label={t("manage.fields.villaN", { villa: r.villa_number })}>{r.villa_number}</span>
      <div className="min-w-0 flex-1 basis-52">
        <p className="flex flex-wrap items-center gap-2">
          <strong>{r.full_name}</strong>
          <Badge tone={r.status === "active" ? "success" : "error"}>{t(`manage.residents.status.${r.status}`)}</Badge>
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted">
          <Mobile value={r.mobile} />
          {r.id_last4 ? <span>{t("manage.fields.idLast4")} <span className="num" dir="ltr">•••• {r.id_last4}</span></span> : null}
          <span className="num">{t("manage.residents.since", { date: formatDate(r.since, lang) })}</span>
        </p>
        {r.status === "suspended" && r.status_reason ? <p className="mt-1 text-sm text-error">{t("manage.residents.reason", { reason: r.status_reason })}</p> : null}
      </div>
      {confirm ? (
        <ReasonForm label={t(suspend ? "manage.residents.suspendReason" : "manage.residents.reactivateNote")}
          confirmLabel={t(suspend ? "manage.residents.suspend" : "manage.residents.reactivate")} required={suspend} danger={suspend}
          busy={busy} error={error} onConfirm={run} onCancel={() => { setConfirm(false); setError(null); }} />
      ) : (
        <Button size="sm" variant={suspend ? "quiet" : "secondary"} onClick={() => setConfirm(true)} className="w-full sm:w-auto">
          {t(suspend ? "manage.residents.suspend" : "manage.residents.reactivate")}
        </Button>
      )}
    </li>
  );
}

export default function AdminResidentsPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const [filter, setFilter] = useState<ResidentFilter>("active");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search);
  const [offset, setOffset] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setOffset(0), [filter, debounced]);
  const q = useAsync(() => fetchResidents(compoundId, filter, debounced, LIMIT, offset), [compoundId, filter, debounced, offset]);

  return (
    <AppShell role="ADMIN" title={t("manage.residents.title")}>
      <div className="grid min-w-0 max-w-[1100px] grid-cols-1 gap-4">
        <div className="flex flex-wrap items-start gap-3">
          <SearchBox value={search} onChange={setSearch} placeholder={t("manage.residents.search")} />
        </div>
        <Chips label={t("reports.log.filterLabel")} value={filter} onChange={setFilter}
          options={(["active", "suspended", "all"] as const).map((f) => ({ value: f, label: t(`manage.residents.filters.${f}`) }))} />
        <p className="text-sm text-muted">{t("manage.residents.note")}</p>
        {msg ? <p role="status" className="rounded-md bg-sage p-3 font-bold text-primary">{msg}</p> : null}
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              <p className="num border-b border-line px-4 py-3 text-sm font-bold" aria-live="polite">{t("manage.residents.count", { count: q.data.total })}</p>
              {q.data.items.length === 0 ? <p className="p-6 text-center text-muted">{t("manage.residents.empty")}</p> : (
                <ul>{q.data.items.map((r) => <ResidentItem key={r.profile_id} r={r} onChanged={(m) => { setMsg(m); void q.reload(); }} />)}</ul>
              )}
              <Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
