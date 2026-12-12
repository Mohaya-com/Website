import { useState } from "react";
import { useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { CalendarClock, Check, RotateCcw, Star, UserRound } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { fetchRequest, MaintenanceError, rateRequest, residentAction, type MaintenanceDetail } from "@/features/maintenance/api";
import { CategoryTile, PriorityBadge, ProgressSteps, StatusBadge } from "@/features/maintenance/ui";

export function RequestHeader({ r }: { r: MaintenanceDetail }) {
  const { t } = useTranslation();
  return (
    <section className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <CategoryTile code={r.category} />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-extrabold">{t(`maintenance.categories.${r.category}`)}</h2>
          <p className="num text-sm text-muted">{t("maintenance.reference", { ref: r.reference })} • {t("maintenance.villa", { villa: r.villa_number })}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2"><StatusBadge status={r.status} /><PriorityBadge priority={r.priority} /></div>
      <p className="mt-3 whitespace-pre-line leading-relaxed">{r.description}</p>
      {r.attachments.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {r.attachments.map((a) => (
            <li key={a.id} className="size-20 overflow-hidden rounded-md border border-line bg-mist">
              {a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer"><img src={a.url} alt="" className="size-full object-cover" /></a> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function TechnicianCard({ r }: { r: MaintenanceDetail }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <section className="grid gap-3 rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <UserRound aria-hidden="true" className="size-5 shrink-0 text-muted" />
        <div className="min-w-0">
          <p className="text-xs text-muted">{t("maintenance.technician")}</p>
          <p className="font-bold">{r.technician?.full_name ?? t("maintenance.noTechnician")}</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <CalendarClock aria-hidden="true" className="size-5 shrink-0 text-muted" />
        <div className="min-w-0">
          <p className="text-xs text-muted">{t("maintenance.scheduled")}</p>
          <p className="num font-bold">{r.scheduled_at ? formatDateTime(r.scheduled_at, lang) : r.preferred_at ? `${formatDateTime(r.preferred_at, lang)} *` : "—"}</p>
        </div>
      </div>
    </section>
  );
}

export function HistoryList({ r }: { r: MaintenanceDetail }) {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  return (
    <section aria-labelledby="hist-h" className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
      <h2 id="hist-h" className="text-lg font-extrabold">{t("maintenance.history")}</h2>
      <ul className="mt-2">
        {r.history.map((h) => (
          <li key={h.id} className={cn("border-b border-line py-3 last:border-0", h.is_internal && "rounded-md border-0 bg-warning-soft/60 px-3")}>
            <div className="flex flex-wrap items-center gap-2">
              {h.from_status !== h.to_status ? <StatusBadge status={h.to_status} /> : null}
              {h.is_internal ? <span className="text-xs font-bold text-[#7a5416]">{t("maintenance.internalTag")}</span> : null}
              <span className="num text-xs text-muted">{formatDateTime(h.created_at, lang)}{` • ${h.actor_name ?? t("maintenance.management")}`}</span>
            </div>
            {h.note ? <p className="mt-1 whitespace-pre-line text-sm">{h.note}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={t("maintenance.rateTitle")} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={t("maintenance.rateStar", { n })} onClick={() => onChange(n)}
          className="grid size-11 place-items-center rounded-md focus-visible:outline-2 focus-visible:outline-focus">
          <Star aria-hidden="true" className={cn("size-8", n <= value ? "fill-[#d39a2c] text-[#d39a2c]" : "text-line")} />
        </button>
      ))}
    </div>
  );
}

function ResidentActions({ r, onChanged }: { r: MaintenanceDetail; onChanged: (msg: string) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reopening, setReopening] = useState(false);
  const [note, setNote] = useState("");
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");

  async function run(key: string, fn: () => Promise<void>, msg: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      onChanged(msg);
    } catch (e) {
      const code = e instanceof MaintenanceError ? e.message : "UNKNOWN";
      setError(t(`maintenance.errors.${code}`, { defaultValue: t("maintenance.errors.UNKNOWN") }));
    } finally {
      setBusy(null);
    }
  }

  const canRate = (r.status === "resident_confirmed" || r.status === "closed") && r.rating == null;
  const canCancel = r.allowed.includes("cancelled");
  if (r.status !== "completed" && !canRate && !canCancel) return null;

  return (
    <section aria-live="polite" className={cn("grid gap-3 rounded-lg border p-4 sm:p-5", r.status === "completed" ? "border-[#e3cf9f] bg-warning-soft" : "border-line bg-ivory")}>
      {r.status === "completed" ? (
        <>
          <h2 className="text-lg font-extrabold">{t("maintenance.confirmTitle")}</h2>
          {reopening ? (
            <>
              <Field label={t("maintenance.reopenNote")} required>
                {({ id }) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
              <Button variant="secondary" disabled={note.trim().length < 3} loading={busy === "reopen"}
                onClick={() => run("reopen", () => residentAction(r.id, "reopen", note.trim()), t("maintenance.status.reopened"))}>
                <RotateCcw aria-hidden="true" />{t("maintenance.reopen")}
              </Button>
            </>
          ) : (
            <div className="grid gap-2 sm:flex">
              <Button loading={busy === "confirm"} onClick={() => run("confirm", () => residentAction(r.id, "confirm"), t("maintenance.status.resident_confirmed"))} className="sm:min-w-44">
                <Check aria-hidden="true" />{t("maintenance.confirm")}
              </Button>
              <Button variant="secondary" onClick={() => setReopening(true)}><RotateCcw aria-hidden="true" />{t("maintenance.reopen")}</Button>
            </div>
          )}
        </>
      ) : null}
      {canRate ? (
        <>
          <h2 className="text-lg font-extrabold">{t("maintenance.rateTitle")}</h2>
          <Stars value={rating} onChange={setRating} />
          <Field label={t("maintenance.rateComment")}>
            {({ id }) => <Textarea id={id} rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />}
          </Field>
          <Button disabled={rating === 0} loading={busy === "rate"} onClick={() => run("rate", () => rateRequest(r.id, rating, comment.trim() || undefined), t("maintenance.thanks"))}>
            {t("maintenance.sendRating")}
          </Button>
        </>
      ) : null}
      {canCancel ? (
        <Button variant="quiet" loading={busy === "cancel"}
          onClick={() => window.confirm(t("maintenance.cancelConfirm", { ref: r.reference })) && run("cancel", () => residentAction(r.id, "cancel"), t("maintenance.status.cancelled"))}>
          {t("maintenance.cancel")}
        </Button>
      ) : null}
      {error ? <p role="alert" className="text-sm font-bold text-error">{error}</p> : null}
    </section>
  );
}

function SidePanels({ r }: { r: MaintenanceDetail }) {
  const { t } = useTranslation();
  return (
    <>
      <TechnicianCard r={r} />
      <section className="rounded-lg border border-line bg-ivory p-4 sm:p-5">
        <h2 className="mb-3 text-lg font-extrabold">{t("maintenance.progress")}</h2>
        <ProgressSteps status={r.status} reached={r.history.map((h) => h.to_status)} />
      </section>
    </>
  );
}

export default function ResidentRequestDetailPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const q = useAsync(() => fetchRequest(id), [id]);
  const [toast, setToast] = useState<string | null>(null);
  const r = q.data;
  return (
    <AppShell role="RESIDENT" title={r ? t(`maintenance.categories.${r.category}`) : t("maintenance.title")}>
      <QueryState loading={q.loading && !r} error={q.error} onRetry={q.reload}>
        {r ? (
          <div className="mx-auto grid w-full max-w-[1000px] grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
            <div className="grid min-w-0 grid-cols-1 gap-5">
              {toast ? <p role="status" className="rounded-md bg-[#dcefe8] p-3 text-sm font-bold text-[#0f6450]">{toast}</p> : null}
              <RequestHeader r={r} />
              <ResidentActions r={r} onChanged={(m) => { setToast(m); void q.reload(); }} />
              <div className="grid grid-cols-1 gap-5 lg:hidden"><SidePanels r={r} /></div>
              <HistoryList r={r} />
            </div>
            <div className="hidden min-w-0 grid-cols-1 gap-5 lg:grid"><SidePanels r={r} /></div>
          </div>
        ) : null}
      </QueryState>
    </AppShell>
  );
}
