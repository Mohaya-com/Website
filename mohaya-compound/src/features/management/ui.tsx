import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const selectCls = "min-h-11 w-full rounded-md border border-line bg-ivory px-3 text-base focus-visible:outline-2 focus-visible:outline-focus";

export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const h = setTimeout(() => setV(value), ms); return () => clearTimeout(h); }, [value, ms]);
  return v;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block min-w-0 flex-1 basis-64">
      <span className="sr-only">{placeholder}</span>
      <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted" />
      <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="ps-11" />
    </label>
  );
}

/** Saudi mobile in a readable, direction-isolated form: +966 5X XXX XXXX. */
export function Mobile({ value }: { value: string | null }) {
  if (!value) return null;
  const m = value.match(/^\+966(\d{2})(\d{3})(\d{4})$/);
  const text = m ? `+966 ${m[1]} ${m[2]} ${m[3]}` : value;
  return <a href={`tel:${value}`} dir="ltr" className="num inline-block underline-offset-2 hover:underline">{text}</a>;
}

/** Inline confirm with an optional or required reason. Shows success only after the server confirms (caller awaits). */
export function ReasonForm({ label, confirmLabel, required, danger, busy, error, onConfirm, onCancel }: {
  label: string; confirmLabel: string; required?: boolean; danger?: boolean; busy?: boolean; error?: string | null;
  onConfirm: (reason: string) => void; onCancel: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return (
    <form noValidate className="grid w-full gap-2 rounded-md border border-line bg-paper p-3" onSubmit={(e) => {
      e.preventDefault();
      if (required && reason.trim().length < 3) return setMissing(true);
      setMissing(false);
      onConfirm(reason.trim());
    }}>
      <label htmlFor={id} className="text-sm font-bold">{label}{required ? <span aria-hidden="true" className="text-error"> *</span> : null}</label>
      <textarea id={id} value={reason} maxLength={300} rows={2} onChange={(e) => setReason(e.target.value)} aria-invalid={missing || undefined}
        className="min-h-11 w-full rounded-md border border-line bg-ivory px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-focus" />
      {missing ? <p role="alert" className="text-sm font-bold text-error">{t("manage.reasonRequired")}</p> : null}
      {error ? <p role="alert" className="text-sm font-bold text-error">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant={danger ? "danger" : "primary"} loading={busy}>{confirmLabel}</Button>
        <Button type="button" size="sm" variant="quiet" onClick={onCancel} disabled={busy}>{t("common.cancel")}</Button>
      </div>
    </form>
  );
}

export function errorText(t: TFunction, err: unknown) {
  const code = err instanceof Error ? err.message : "UNKNOWN";
  return t(`manage.errors.${code}`, { defaultValue: t("manage.errors.UNKNOWN") });
}
