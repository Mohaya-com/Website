import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck, ShieldX } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { QueryState } from "@/components/query-state";
import { useAsync } from "@/hooks/use-async";
import { useLanguage } from "@/hooks/use-language";
import { formatDateTime } from "@/lib/datetime";
import { useSession } from "@/features/auth/session";
import { fetchAudit, fetchAuditIntegrity, type AuditRow } from "@/features/reports/api";
import { DateRangeBar, ExportButton, Pager, useRange } from "@/features/reports/ui";

const LIMIT = 50;
const AREAS = ["account", "alert", "delivery", "delivery_worker", "gate_request", "invitation", "maintenance", "pass", "registration", "report", "settings", "staff", "technician", "visit", "visitor"];

function details(d: Record<string, unknown>) {
  return Object.entries(d).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
}

export default function AdminAuditPage() {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const { membership } = useSession();
  const compoundId = membership?.compound_id ?? "";
  const areaId = useId();
  const { preset, range, setPreset, setRange } = useRange("7d");
  const [area, setArea] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [range.from, range.to, area]);
  const integrity = useAsync(() => fetchAuditIntegrity(compoundId), [compoundId]);
  const q = useAsync(() => fetchAudit(compoundId, range, area || null, LIMIT, offset), [compoundId, range.from, range.to, area, offset]);
  const areaLabel = (action: string) => t(`reports.audit.areas.${action.split(".")[0]}`, { defaultValue: action.split(".")[0] });

  return (
    <AppShell role="ADMIN" title={t("reports.audit.title")}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        {integrity.data ? (
          integrity.data.broken_at === null ? (
            <p role="status" className="flex items-center gap-2 rounded-md border border-[#cfe3da] bg-sage/60 px-4 py-3 text-sm font-bold text-primary">
              <ShieldCheck aria-hidden="true" className="size-5 shrink-0" />{t("reports.audit.intact", { count: integrity.data.entries })}
            </p>
          ) : (
            <p role="alert" className="flex items-center gap-2 rounded-md bg-error-soft px-4 py-3 text-sm font-bold text-error">
              <ShieldX aria-hidden="true" className="size-5 shrink-0" />{t("reports.audit.broken", { seq: integrity.data.broken_at })}
            </p>
          )
        ) : null}
        <DateRangeBar preset={preset} range={range} onChange={(p, r) => { setPreset(p); setRange(r); }} />
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor={areaId} className="grid min-w-0 flex-1 basis-56 gap-1 text-sm font-bold">{t("reports.audit.area")}
            <select id={areaId} value={area} onChange={(e) => setArea(e.target.value)}
              className="min-h-[50px] rounded-sm border border-line bg-ivory px-3 text-base focus-visible:outline-2 focus-visible:outline-focus">
              <option value="">{t("reports.audit.allAreas")}</option>
              {AREAS.map((a) => <option key={a} value={a}>{t(`reports.audit.areas.${a}`)}</option>)}
            </select>
          </label>
          <ExportButton compoundId={compoundId} dataset="audit" range={range} />
        </div>
        <QueryState loading={q.loading && !q.data} error={q.error} onRetry={q.reload}>
          {q.data ? (
            <section className="rounded-lg border border-line bg-ivory">
              <p className="num border-b border-line px-4 py-3 text-sm text-muted" aria-live="polite">{t("reports.log.count", { count: q.data.total })}</p>
              {q.data.items.length === 0 ? <p className="p-4 text-muted">{t("reports.audit.empty")}</p> : (
                <ol>
                  {q.data.items.map((r: AuditRow) => (
                    <li key={r.seq} className="grid gap-0.5 border-b border-line px-4 py-3 last:border-0 sm:grid-cols-[5rem_1fr_auto] sm:gap-4">
                      <span className="num text-xs text-muted">#{r.seq}</span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-bold">{areaLabel(r.action)}</span>
                          <code dir="ltr" className="text-sm font-bold">{r.action}</code>
                        </span>
                        {Object.keys(r.details).length ? <span dir="ltr" className="num mt-0.5 block truncate text-start text-xs text-muted">{details(r.details)}</span> : null}
                      </span>
                      <span className="num text-xs text-muted sm:text-end">
                        <span className="block font-bold text-ink">{r.actor_name ?? t("reports.audit.system")}</span>
                        {formatDateTime(r.created_at, lang)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <Pager total={q.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
            </section>
          ) : null}
        </QueryState>
      </div>
    </AppShell>
  );
}
