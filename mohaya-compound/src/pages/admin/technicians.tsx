import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { normalizeSaudiMobile } from "@/lib/digits";
import { useSession } from "@/features/auth/session";
import { CATEGORY_CODES, fetchTechnicians, MaintenanceError, saveTechnician, type CategoryCode, type Technician } from "@/features/maintenance/api";
import { CategoryTile } from "@/features/maintenance/ui";

const selectCls = "min-h-11 w-full rounded-md border border-line bg-ivory px-3 text-base focus-visible:outline-2 focus-visible:outline-focus";

function TechnicianForm({ compoundId, initial, onSaved, onCancel }: { compoundId: string; initial?: Technician; onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.full_name ?? "");
  const [mobile, setMobile] = useState(initial?.mobile ? "0" + initial.mobile.slice(4) : "");
  const [category, setCategory] = useState<CategoryCode | "">(initial?.category ?? "");
  const [external, setExternal] = useState(initial?.is_external ?? false);
  const [active, setActive] = useState(initial?.is_active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const m = mobile.trim() ? normalizeSaudiMobile(mobile) : null;
    if (name.trim().length < 2) return setError(t("invites.errors.nameTooShort"));
    if (mobile.trim() && !m) return setError(t("invites.errors.mobileInvalid"));
    setBusy(true);
    setError(null);
    try {
      await saveTechnician(compoundId, { id: initial?.id, fullName: name.trim(), mobile: m, category: category || null, isExternal: external, isActive: active });
      onSaved();
    } catch (err) {
      const code = err instanceof MaintenanceError ? err.message : "UNKNOWN";
      setError(t(`maintenance.errors.${code}`, { defaultValue: t("maintenance.errors.UNKNOWN") }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={t("maintenance.technicians.name")} required>
          {({ id }) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label={t("maintenance.technicians.mobile")}>
          {({ id }) => <Input id={id} type="tel" inputMode="tel" dir="ltr" className="num text-start" value={mobile} onChange={(e) => setMobile(e.target.value)} />}
        </Field>
        <Field label={t("maintenance.technicians.specialty")}>
          {({ id }) => (
            <select id={id} value={category} onChange={(e) => setCategory(e.target.value as CategoryCode | "")} className={selectCls}>
              <option value="">{t("maintenance.technicians.any")}</option>
              {CATEGORY_CODES.map((c) => <option key={c} value={c}>{t(`maintenance.categories.${c}`)}</option>)}
            </select>
          )}
        </Field>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox label={t("maintenance.technicians.external")} checked={external} onChange={(e) => setExternal(e.target.checked)} />
        <Checkbox label={t("maintenance.technicians.active")} checked={active} onChange={(e) => setActive(e.target.checked)} />
      </div>
      {error ? <p role="alert" className="text-sm font-bold text-error">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>{t("maintenance.technicians.save")}</Button>
        <Button type="button" variant="quiet" onClick={onCancel}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

export default function AdminTechniciansPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchTechnicians(compoundId), [compoundId]);
  const [editing, setEditing] = useState<Technician | "new" | null>(null);

  return (
    <AppShell role="ADMIN" title={t("maintenance.technicians.title")}>
      <div className="grid min-w-0 max-w-[1000px] grid-cols-1 gap-5">
        {editing ? (
          <TechnicianForm key={editing === "new" ? "new" : editing.id} compoundId={compoundId} initial={editing === "new" ? undefined : editing}
            onSaved={() => { setEditing(null); void q.reload(); }} onCancel={() => setEditing(null)} />
        ) : (
          <Button size="lg" onClick={() => setEditing("new")} className="w-full sm:w-auto sm:justify-self-start"><Plus aria-hidden="true" />{t("maintenance.technicians.add")}</Button>
        )}
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data?.length ? (
            <ul className="grid gap-3 md:grid-cols-2">
              {q.data.map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => setEditing(x)}
                    className="flex w-full items-center gap-3 rounded-lg border border-line bg-ivory p-4 text-start hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-focus">
                    <CategoryTile code={x.category ?? "other"} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <strong>{x.full_name}</strong>
                        {x.is_external ? <Badge tone="warning">{t("maintenance.technicians.externalShort")}</Badge> : null}
                        {!x.is_active ? <Badge>{t("maintenance.technicians.inactive")}</Badge> : null}
                      </span>
                      <span className="num block text-sm text-muted">
                        {x.category ? t(`maintenance.categories.${x.category}`) : t("maintenance.technicians.any")} • {t("maintenance.technicians.openJobs", { count: x.open_jobs })}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : q.data ? <p className="text-muted">{t("maintenance.technicians.empty")}</p> : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
