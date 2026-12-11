import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAsync } from "@/hooks/use-async";
import { parseVillaNumbers } from "@/lib/villa-numbers";
import { useSession } from "@/features/auth/session";
import { Chips, Pager } from "@/features/reports/ui";
import { addVillas, fetchVillas, setVillaActive, type VillaFilter, type VillaRow } from "@/features/management/api";
import { errorText, SearchBox, useDebounced } from "@/features/management/ui";

const LIMIT = 30;
const FILTERS: VillaFilter[] = ["all", "occupied", "vacant", "pending", "inactive"];

function AddVillas({ compoundId, onDone }: { compoundId: string; onDone: (msg: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <Button size="lg" onClick={() => setOpen(true)} className="w-full sm:w-auto"><Plus aria-hidden="true" />{t("manage.villas.add")}</Button>;
  return (
    <form noValidate className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-5" onSubmit={async (e) => {
      e.preventDefault();
      const numbers = parseVillaNumbers(value);
      if (!numbers) return setError(t("manage.villas.invalidNumbers"));
      setBusy(true);
      setError(null);
      try {
        const r = await addVillas(compoundId, numbers);
        onDone(t("manage.villas.added", { added: r.added, skipped: r.skipped.length }));
        setOpen(false);
        setValue("");
      } catch (err) { setError(errorText(t, err)); } finally { setBusy(false); }
    }}>
      <Field label={t("manage.villas.numbers")} hint={t("manage.villas.numbersHint")} required>
        {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} dir="ltr" className="num text-start" value={value} onChange={(e) => setValue(e.target.value)} placeholder="121-125, 130" />}
      </Field>
      {error ? <p role="alert" className="text-sm font-bold text-error">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>{t("manage.villas.save")}</Button>
        <Button type="button" variant="quiet" onClick={() => { setOpen(false); setError(null); }}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

function VillaCard({ v, onChanged }: { v: VillaRow; onChanged: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = !v.is_active ? "inactive" : v.resident_name ? "occupied" : v.pending_request ? "pending" : "vacant";
  const tone = { occupied: "success", pending: "warning", vacant: "neutral", inactive: "error" } as const;
  async function toggle() {
    setBusy(true);
    setError(null);
    try { await setVillaActive(v.id, !v.is_active); onChanged(); } catch (err) { setError(errorText(t, err)); } finally { setBusy(false); }
  }
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-ivory p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="num text-2xl font-extrabold">{v.number}</span>
        <Badge tone={tone[state]}>{t(`manage.villas.state.${state}`)}</Badge>
      </div>
      <p className="min-h-6 truncate text-sm">
        {v.resident_name ? (
          <>{v.resident_name}{v.resident_status === "suspended" ? <span className="text-error"> · {t("manage.residents.status.suspended")}</span> : null}</>
        ) : v.pending_request ? (
          <Link to="/admin/registrations" className="font-bold text-secondary underline">{t("manage.villas.reviewRequest")}</Link>
        ) : <span className="text-muted">{t("manage.villas.noResident")}</span>}
      </p>
      <p className="num text-xs text-muted">{t("manage.villas.visits30", { count: v.visits_30d })}</p>
      {error ? <p role="alert" className="text-xs font-bold text-error">{error}</p> : null}
      {!v.resident_name && !v.pending_request ? (
        <Button size="sm" variant="quiet" loading={busy} onClick={toggle} className="mt-auto">
          {v.is_active ? t("manage.villas.deactivate") : t("manage.villas.activate")}
        </Button>
      ) : null}
    </li>
  );
}

export default function AdminVillasPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const [filter, setFilter] = useState<VillaFilter>("all");
  const [search, setSearch] = useState("");
  const debounced = useDebounced(search);
  const [offset, setOffset] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setOffset(0), [filter, debounced]);
  const q = useAsync(() => fetchVillas(compoundId, filter, debounced, LIMIT, offset), [compoundId, filter, debounced, offset]);
  const c = q.data?.counts;

  return (
    <AppShell role="ADMIN" title={t("manage.villas.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        {c ? (
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {(["all", "occupied", "vacant", "pending"] as const).map((k) => (
              <div key={k} className="rounded-lg border border-line bg-ivory p-4">
                <dt className="text-sm text-muted">{t(`manage.villas.kpi.${k}`)}</dt>
                <dd className="num text-2xl font-extrabold">{c[k]}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <AddVillas compoundId={compoundId} onDone={(m) => { setMsg(m); void q.reload(); }} />
        {msg ? <p role="status" className="rounded-md bg-sage p-3 font-bold text-primary">{msg}</p> : null}
        <div className="flex flex-wrap items-start gap-3">
          <SearchBox value={search} onChange={setSearch} placeholder={t("manage.villas.search")} />
        </div>
        <Chips label={t("reports.log.filterLabel")} value={filter} onChange={setFilter}
          options={FILTERS.map((f) => ({ value: f, label: c ? `${t(`manage.villas.filters.${f}`)} (${c[f]})` : t(`manage.villas.filters.${f}`) }))} />
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            q.data.items.length === 0 ? <p className="rounded-lg border border-line bg-ivory p-6 text-center text-muted">{t("manage.villas.empty")}</p> : (
              <section className="grid gap-3">
                <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
                  {q.data.items.map((v) => <VillaCard key={v.id} v={v} onChanged={q.reload} />)}
                </ul>
                <div className="rounded-lg border border-line bg-ivory"><Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} /></div>
              </section>
            )
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
