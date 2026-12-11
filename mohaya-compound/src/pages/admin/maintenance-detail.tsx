import { useState } from "react";
import { Link, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Phone, Star, Ticket } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import {
  addNote, assignTechnician, fetchRequest, fetchTechnicians, MaintenanceError, updateStatus,
  type MaintenanceDetail, type MaintenanceStatus, type Technician,
} from "@/features/maintenance/api";
import { passUrl } from "@/features/visitors/api";
import { HistoryList, RequestHeader, TechnicianCard } from "@/pages/resident/request-detail";

const selectCls = "min-h-11 w-full rounded-md border border-line bg-ivory px-3 text-base focus-visible:outline-2 focus-visible:outline-focus";

/** datetime-local value in Asia/Riyadh for an ISO time. */
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(`${v}:00+03:00`).toISOString() : null);

function useAction(onDone: (msg: string) => void) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      onDone(t("maintenance.admin.saved"));
    } catch (e) {
      const code = e instanceof MaintenanceError ? e.message : "UNKNOWN";
      setError(t(`maintenance.errors.${code}`, { defaultValue: t("maintenance.errors.UNKNOWN") }));
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, run };
}

function AssignPanel({ r, technicians, onDone }: { r: MaintenanceDetail; technicians: Technician[]; onDone: (m: string) => void }) {
  const { t } = useTranslation();
  const [tech, setTech] = useState(r.technician?.id ?? "");
  const [when, setWhen] = useState(toLocal(r.scheduled_at ?? r.preferred_at));
  const [pass, setPass] = useState(r.pass_issued);
  const a = useAction(onDone);
  const sorted = [...technicians.filter((x) => x.is_active)].sort((x, y) => Number(y.category === r.category) - Number(x.category === r.category));
  const selected = technicians.find((x) => x.id === tech);
  return (
    <section aria-labelledby="assign-h" className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <h2 id="assign-h" className="text-lg font-extrabold">{t("maintenance.admin.assign")}</h2>
      <Field label={t("maintenance.admin.technicianLabel")} required>
        {({ id }) => (
          <select id={id} value={tech} onChange={(e) => { setTech(e.target.value); setPass(!!technicians.find((x) => x.id === e.target.value)?.is_external); }} className={selectCls}>
            <option value="" disabled>—</option>
            {sorted.map((x) => (
              <option key={x.id} value={x.id}>
                {x.full_name} · {x.category ? t(`maintenance.categories.${x.category}`) : t("maintenance.technicians.any")} · {t("maintenance.technicians.openJobs", { count: x.open_jobs })}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t("maintenance.admin.scheduleLabel")}>
        {({ id }) => <Input id={id} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}
      </Field>
      {selected?.is_external ? <Checkbox label={t("maintenance.admin.issuePass")} hint={t("maintenance.admin.passHint")} checked={pass} onChange={(e) => setPass(e.target.checked)} /> : null}
      <Button disabled={!tech} loading={a.busy === "assign"} onClick={() => a.run("assign", () => assignTechnician(r.id, tech, fromLocal(when), pass && !!selected?.is_external))}>
        {t("maintenance.admin.saveAssign")}
      </Button>
      {a.error ? <p role="alert" className="text-sm font-bold text-error">{a.error}</p> : null}
    </section>
  );
}

function StatusPanel({ r, onDone }: { r: MaintenanceDetail; onDone: (m: string) => void }) {
  const { t } = useTranslation();
  const options = r.allowed.filter((s) => s !== "assigned" && s !== "scheduled" && s !== "resident_confirmed");
  const [to, setTo] = useState<MaintenanceStatus | "">("");
  const [note, setNote] = useState("");
  const [internal, setInternal] = useState(false);
  const a = useAction((m) => { setNote(""); setTo(""); onDone(m); });
  return (
    <section aria-labelledby="status-h" className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <h2 id="status-h" className="text-lg font-extrabold">{t("maintenance.admin.setStatus")}</h2>
      {options.length ? (
        <Field label={t("maintenance.admin.setStatus")}>
          {({ id }) => (
            <select id={id} value={to} onChange={(e) => setTo(e.target.value as MaintenanceStatus)} className={selectCls}>
              <option value="">—</option>
              {options.map((s) => <option key={s} value={s}>{t(`maintenance.status.${s}`)}</option>)}
            </select>
          )}
        </Field>
      ) : null}
      <Field label={t("maintenance.admin.noteLabel")}>
        {({ id }) => <Textarea id={id} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <Checkbox label={t("maintenance.admin.internal")} checked={internal} onChange={(e) => setInternal(e.target.checked)} />
      <Button loading={!!a.busy} disabled={!to && note.trim().length < 2}
        onClick={() => a.run("save", () => (to ? updateStatus(r.id, to, note.trim() || undefined, internal) : addNote(r.id, note.trim(), internal)))}>
        {to ? t("maintenance.admin.setStatus") : t("maintenance.admin.addNote")}
      </Button>
      {a.error ? <p role="alert" className="text-sm font-bold text-error">{a.error}</p> : null}
    </section>
  );
}

export default function AdminMaintenanceDetailPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { id = "" } = useParams();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const q = useAsync(() => fetchRequest(id), [id]);
  const techs = useAsync(() => fetchTechnicians(compoundId), [compoundId]);
  const [toast, setToast] = useState<string | null>(null);
  const accept = useAction((m) => { setToast(m); void q.reload(); });
  const r = q.data;
  const Back = lang === "ar" ? ArrowRight : ArrowLeft;
  const done = (m: string) => { setToast(m); void q.reload(); void techs.reload(); };

  return (
    <AppShell role="ADMIN" title={r ? t("maintenance.reference", { ref: r.reference }) : t("maintenance.admin.title")}>
      <Link to="/admin/maintenance" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-primary"><Back aria-hidden="true" className="size-4" />{t("maintenance.admin.back")}</Link>
      <QueryState loading={q.loading && !r} error={q.error} onRetry={q.reload}>
        {r ? (
          <div className="grid min-w-0 grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
            <div className="grid min-w-0 grid-cols-1 gap-5">
              {toast ? <p role="status" className="rounded-md bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">{toast}</p> : null}
              <RequestHeader r={r} />
              {r.allowed.includes("accepted") ? (
                <Button size="lg" loading={!!accept.busy} onClick={() => accept.run("accept", () => updateStatus(r.id, "accepted"))} className="sm:justify-self-start sm:min-w-48">
                  <Check aria-hidden="true" />{t("maintenance.admin.accept")}
                </Button>
              ) : null}
              {accept.error ? <p role="alert" className="text-sm font-bold text-error">{accept.error}</p> : null}
              <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
                {r.allowed.includes("assigned") || r.allowed.includes("scheduled") ? <AssignPanel r={r} technicians={techs.data ?? []} onDone={done} /> : null}
                <StatusPanel r={r} onDone={done} />
              </div>
              <HistoryList r={r} />
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-5">
              <section className="grid gap-2 rounded-lg border border-line bg-ivory p-4 sm:p-5">
                <p className="text-xs text-muted">{t("maintenance.admin.resident")}</p>
                <p className="font-bold">{r.contact_name} · {t("maintenance.villa", { villa: r.villa_number })}</p>
                {r.contact_mobile ? (
                  <a href={`tel:${r.contact_mobile}`} dir="ltr" className="num inline-flex min-h-11 items-center gap-2 justify-self-start font-bold text-primary"><Phone aria-hidden="true" className="size-4" />{r.contact_mobile}</a>
                ) : null}
              </section>
              <TechnicianCard r={r} />
              {r.pass_issued ? (
                <section className="grid gap-2 rounded-md bg-sage p-3">
                  <p className="flex items-center gap-2 text-sm font-bold text-primary"><Ticket aria-hidden="true" className="size-4" />{t("maintenance.admin.passIssued")}</p>
                  {r.pass_token ? (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(passUrl(r.pass_token!)); setToast(t("invites.copied")); }}>{t("maintenance.admin.copyPass")}</Button>
                      <Button size="sm" variant="secondary" asChild>
                        <a href={`https://wa.me/?text=${encodeURIComponent(passUrl(r.pass_token))}`} target="_blank" rel="noopener noreferrer">{t("invites.whatsapp")}</a>
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
              <section className="grid gap-2 rounded-lg border border-line bg-ivory p-4 sm:p-5">
                <p className="text-xs text-muted">{t("maintenance.admin.rating")}</p>
                {r.rating ? (
                  <>
                    <p className="flex gap-0.5" aria-label={t("maintenance.rateStar", { n: r.rating })}>
                      {[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden="true" className={cn("size-5", n <= r.rating! ? "fill-[#d39a2c] text-[#d39a2c]" : "text-line")} />)}
                    </p>
                    {r.rating_comment ? <p className="text-sm">{r.rating_comment}</p> : null}
                  </>
                ) : <p className="text-muted">{t("maintenance.admin.noRating")}</p>}
              </section>
            </div>
          </div>
        ) : null}
      </QueryState>
    </AppShell>
  );
}
