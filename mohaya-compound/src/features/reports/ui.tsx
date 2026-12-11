import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { downloadCsv, toCsv } from "@/lib/csv";
import { isValidRange, presetRange, type DateRange, type RangePreset } from "@/lib/date-range";
import { exportRows, type Dataset } from "./api";

// ---------------------------------------------------------------------------
// Filter chips (aria-pressed buttons)
// ---------------------------------------------------------------------------
export function Chips<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}
          className={cn("min-h-11 rounded-full border px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-focus",
            value === o.value ? "border-primary bg-primary text-white" : "border-line bg-ivory text-ink hover:border-primary/40")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Date range: presets + custom from/to (Riyadh calendar days)
// ---------------------------------------------------------------------------
const PRESETS: RangePreset[] = ["today", "7d", "30d", "month", "custom"];

export function useRange(initial: Exclude<RangePreset, "custom"> = "7d") {
  const [preset, setPreset] = useState<RangePreset>(initial);
  const [range, setRange] = useState<DateRange>(() => presetRange(initial));
  return { preset, range, setPreset, setRange };
}

export function DateRangeBar({ preset, range, onChange }: { preset: RangePreset; range: DateRange; onChange: (p: RangePreset, r: DateRange) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(range);
  const [invalid, setInvalid] = useState(false);
  const fromId = useId();
  const toId = useId();
  useEffect(() => setDraft(range), [range]);
  return (
    <div className="grid gap-3">
      <Chips label={t("reports.range.label")} value={preset} onChange={(p) => {
        if (p === "custom") onChange("custom", range);
        else onChange(p, presetRange(p));
      }} options={PRESETS.map((p) => ({ value: p, label: t(`reports.range.${p}`) }))} />
      {preset === "custom" ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => {
          e.preventDefault();
          if (!isValidRange(draft)) return setInvalid(true);
          setInvalid(false);
          onChange("custom", draft);
        }}>
          <label htmlFor={fromId} className="grid gap-1 text-sm font-bold">{t("reports.range.from")}
            <Input id={fromId} type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} className="w-44" />
          </label>
          <label htmlFor={toId} className="grid gap-1 text-sm font-bold">{t("reports.range.to")}
            <Input id={toId} type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} className="w-44" />
          </label>
          <Button type="submit" variant="secondary">{t("reports.range.apply")}</Button>
          {invalid ? <p role="alert" className="basis-full text-sm font-bold text-error">{t("reports.range.invalid")}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------
export function Pager({ total, limit, offset, onChange }: { total: number; limit: number; offset: number; onChange: (offset: number) => void }) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.floor(offset / limit) + 1;
  if (pages <= 1) return null;
  return (
    <nav aria-label={t("reports.pager.label")} className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
      <Button variant="quiet" size="sm" disabled={page <= 1} onClick={() => onChange(offset - limit)}>
        <ChevronRight aria-hidden="true" className="rtl:block ltr:hidden" /><ChevronLeft aria-hidden="true" className="ltr:block rtl:hidden" />
        {t("reports.pager.prev")}
      </Button>
      <span className="num text-sm text-muted" aria-live="polite">{t("reports.pager.page", { page, pages })}</span>
      <Button variant="quiet" size="sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>
        {t("reports.pager.next")}
        <ChevronLeft aria-hidden="true" className="rtl:block ltr:hidden" /><ChevronRight aria-hidden="true" className="ltr:block rtl:hidden" />
      </Button>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// CSV export (server picks the columns; the client only labels and formats them)
// ---------------------------------------------------------------------------
export function ExportButton({ compoundId, dataset, range, filters, label, variant = "quiet" }: {
  compoundId: string; dataset: Dataset; range: DateRange; filters?: Record<string, string>; label?: string; variant?: "quiet" | "secondary";
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const { rows, truncated } = await exportRows(compoundId, dataset, range, filters);
      const keys = rows[0] ? Object.keys(rows[0]) : [];
      const csv = toCsv(rows, keys.map((k) => ({ key: k, label: t(`reports.columns.${k}`, { defaultValue: k }) })));
      downloadCsv(`mohaya-${dataset}-${range.from}_${range.to}.csv`, csv);
      setMsg(truncated ? { tone: "warn", text: t("reports.export.truncated") } : { tone: "ok", text: t("reports.export.done", { count: rows.length }) });
    } catch {
      setMsg({ tone: "error", text: t("reports.export.failed") });
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-grid gap-1">
      <Button variant={variant} loading={busy} onClick={run}><Download aria-hidden="true" />{label ?? t("reports.export.title")}</Button>
      {msg ? <span role="status" className={cn("text-xs font-bold", msg.tone === "error" ? "text-error" : msg.tone === "warn" ? "text-warning" : "text-secondary")}>{msg.text}</span> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Charts: plain SVG/CSS (no chart dependency). Each chart has a visually hidden data table.
// ---------------------------------------------------------------------------
export function ChartCard({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-lg border border-line bg-ivory p-4", className)}>
      <h3 id={id} className="mb-3 font-extrabold">{title}</h3>
      {children}
    </section>
  );
}

const SERIES = [
  { key: "visitor", color: "bg-primary", fill: "#183c34" },
  { key: "delivery", color: "bg-[#c79a3e]", fill: "#c79a3e" },
  { key: "maintenance", color: "bg-[#7fa595]", fill: "#7fa595" },
] as const;

export function DailyChart({ data, formatDay }: { data: { day: string; visitor: number; delivery: number; maintenance: number }[]; formatDay: (d: string) => string }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...data.map((d) => d.visitor + d.delivery + d.maintenance));
  const total = data.reduce((s, d) => s + d.visitor + d.delivery + d.maintenance, 0);
  const every = Math.ceil(data.length / 8);
  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-hidden="true">
        {SERIES.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-sm", s.color)} />{t(`reports.charts.legend.${s.key}`)}</li>)}
      </ul>
      {total === 0 ? <p className="py-8 text-center text-sm text-muted">{t("reports.charts.empty")}</p> : (
        <div aria-hidden="true" className="flex h-44 items-end gap-[2px] border-b border-line" dir="ltr">
          {data.map((d) => {
            const sum = d.visitor + d.delivery + d.maintenance;
            return (
              <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${formatDay(d.day)}: ${sum}`}>
                {SERIES.slice().reverse().map((s) => d[s.key] ? (
                  <div key={s.key} className={cn("w-full first:rounded-t-[3px]", s.color)} style={{ height: `${(d[s.key] / max) * 100}%` }} />
                ) : null)}
              </div>
            );
          })}
        </div>
      )}
      {total > 0 ? (
        <div aria-hidden="true" className="num mt-1 flex gap-[2px] text-[10px] text-muted" dir="ltr">
          {data.map((d, i) => <span key={d.day} className="min-w-0 flex-1 truncate text-center">{i % every === 0 ? formatDay(d.day) : ""}</span>)}
        </div>
      ) : null}
      <table className="sr-only">
        <caption>{t("reports.charts.tableCaption")}</caption>
        <thead><tr><th scope="col">{t("reports.charts.day")}</th>{SERIES.map((s) => <th key={s.key} scope="col">{t(`reports.charts.legend.${s.key}`)}</th>)}</tr></thead>
        <tbody>{data.map((d) => <tr key={d.day}><th scope="row">{formatDay(d.day)}</th><td>{d.visitor}</td><td>{d.delivery}</td><td>{d.maintenance}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export function HourlyChart({ data }: { data: number[] }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...data);
  const peak = data.indexOf(Math.max(...data));
  if (data.every((n) => n === 0)) return <p className="py-8 text-center text-sm text-muted">{t("reports.charts.empty")}</p>;
  return (
    <div>
      <div aria-hidden="true" className="flex h-32 items-end gap-[2px] border-b border-line" dir="ltr">
        {data.map((n, h) => (
          <div key={h} className="flex h-full flex-1 flex-col justify-end" title={`${String(h).padStart(2, "0")}:00 — ${n}`}>
            <div className={cn("w-full rounded-t-[2px]", h === peak ? "bg-[#c79a3e]" : "bg-primary/70")} style={{ height: `${(n / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="num mt-1 flex justify-between text-[10px] text-muted" dir="ltr">
        {[0, 6, 12, 18, 23].map((h) => <span key={h}>{String(h).padStart(2, "0")}:00</span>)}
      </div>
      <table className="sr-only">
        <caption>{t("reports.charts.tableCaption")}</caption>
        <thead><tr><th scope="col">{t("reports.charts.hour")}</th><th scope="col">{t("reports.charts.count")}</th></tr></thead>
        <tbody>{data.map((n, h) => <tr key={h}><th scope="row">{String(h).padStart(2, "0")}:00</th><td>{n}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export function BarList({ items }: { items: { label: string; value: number }[] }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length || items.every((i) => i.value === 0)) return <p className="py-6 text-center text-sm text-muted">{t("reports.charts.empty")}</p>;
  return (
    <ul className="grid gap-2.5">
      {items.map((i) => (
        <li key={i.label} className="grid gap-1">
          <span className="flex justify-between gap-2 text-sm"><span className="truncate">{i.label}</span><strong className="num">{i.value}</strong></span>
          <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-mist"><span className="block h-full rounded-full bg-primary" style={{ width: `${(i.value / max) * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

export function Kpi({ label, value, sub, tone = "default" }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "default" | "warning" | "error" | "good" }) {
  return (
    <div className={cn("min-w-0 rounded-md border p-3",
      tone === "default" && "border-line bg-ivory", tone === "warning" && "border-[#ecd9b0] bg-warning-soft",
      tone === "error" && "border-[#efc9c4] bg-error-soft", tone === "good" && "border-[#cfe3da] bg-sage/60")}>
      <small className="block text-xs font-bold text-muted">{label}</small>
      <strong className="num mt-1 block text-2xl leading-tight">{value}</strong>
      {sub ? <small className="mt-0.5 block text-xs text-muted">{sub}</small> : null}
    </div>
  );
}
