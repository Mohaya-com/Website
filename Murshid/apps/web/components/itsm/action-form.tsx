"use client";
import { Alert, Button, cn, FieldHint, Input, Label, Select, Textarea, type ButtonProps } from "@murshid/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useHydrated } from "@/lib/use-hydrated";

type Result = { ok: true; data: unknown } | { ok: false; code: string; message: string };

export interface FieldOption {
  value: string;
  label: string;
}

/** A form field, described with plain data so a server page can pass it to this client form. */
export interface FieldSpec {
  name: string;
  label: string;
  type: "text" | "textarea" | "number" | "date" | "datetime-local" | "select" | "multiselect" | "checkbox" | "checkboxes" | "file" | "hidden";
  required?: boolean;
  hint?: string;
  placeholder?: string;
  /** For a checkbox, "true" checks it; for checkboxes, a comma-separated list. */
  defaultValue?: string;
  options?: FieldOption[];
  /** Adds an empty first option to a select, with this label. */
  emptyOption?: string;
  min?: number | string;
  max?: number | string;
  step?: number;
  minLength?: number;
  maxLength?: number;
  rows?: number;
  accept?: string;
  /** Text of unknown direction (names, free text): dir="auto". Codes and numbers: "ltr". */
  dir?: "auto" | "ltr";
  /** Shown (and submitted) only while another field has one of these values. */
  showWhen?: { field: string; values: string[] };
  /** Narrows a select's options by another field's value: map[value] lists the allowed options. */
  filterBy?: { field: string; map: Record<string, string[]> };
  /** Spans the full width in a two-column form. */
  wide?: boolean;
}

/**
 * A form for a bound server action that takes FormData. Shows the action's error, refreshes the
 * page on success (or navigates to `navigateTo`, or to `data.href` when the action returns one).
 * The submit button stays disabled until hydrated, so it never falls back to a native submit.
 */
export function ActionForm({
  action,
  fields,
  submitLabel,
  successMessage,
  navigateTo,
  resetOnSuccess = false,
  columns = 1,
  variant = "default",
  confirmText,
  className,
}: {
  action: (form: FormData) => Promise<Result>;
  fields: FieldSpec[];
  submitLabel: string;
  successMessage?: string;
  navigateTo?: string;
  resetOnSuccess?: boolean;
  columns?: 1 | 2;
  variant?: ButtonProps["variant"];
  confirmText?: string;
  className?: string;
}) {
  const id = useId();
  const tc = useTranslations("common");
  const router = useRouter();
  const hydrated = useHydrated();
  const formRef = useRef<HTMLFormElement>(null);
  const watched = new Set(fields.flatMap((f) => [f.showWhen?.field, f.filterBy?.field]).filter((x): x is string => !!x));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.filter((f) => watched.has(f.name)).map((f) => [f.name, f.defaultValue ?? (f.type === "select" && !f.emptyOption ? (f.options?.[0]?.value ?? "") : "")])),
  );
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();

  const visible = (f: FieldSpec) => !f.showWhen || f.showWhen.values.includes(values[f.showWhen.field] ?? "");
  const optionsOf = (f: FieldSpec) => {
    if (!f.filterBy) return f.options ?? [];
    const allowed = f.filterBy.map[values[f.filterBy.field] ?? ""];
    return allowed ? (f.options ?? []).filter((o) => allowed.includes(o.value)) : (f.options ?? []);
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirmText && !window.confirm(confirmText)) return;
    const form = new FormData(e.currentTarget);
    start(async () => {
      setError(null);
      setDone(false);
      const result = await action(form);
      if (!result.ok) {
        setError(result.message || tc("error"));
        return;
      }
      setDone(true);
      if (resetOnSuccess) formRef.current?.reset();
      const href = result.data && typeof result.data === "object" && "href" in result.data ? String((result.data as { href: unknown }).href) : navigateTo;
      if (href) router.push(href);
      else router.refresh();
    });
  };

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      onChange={(e) => {
        const target = e.target as unknown as HTMLInputElement | HTMLSelectElement;
        if (target.name && watched.has(target.name)) setValues((v) => ({ ...v, [target.name]: target.value }));
      }}
      className={cn("flex flex-col gap-4", className)}
      noValidate={false}
    >
      <div className={cn("grid gap-4", columns === 2 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1")}>
        {fields.map((f) => {
          if (!visible(f)) return null;
          const fid = `${id}-${f.name}`;
          const hintId = f.hint ? `${fid}-hint` : undefined;
          if (f.type === "hidden") return <input key={f.name} type="hidden" name={f.name} value={f.defaultValue ?? ""} />;
          if (f.type === "checkbox")
            return (
              <div key={f.name} className={cn("flex items-start gap-2", f.wide && "sm:col-span-2")}>
                <input id={fid} type="checkbox" name={f.name} value="true" defaultChecked={f.defaultValue === "true"} className="mt-1 size-4" aria-describedby={hintId} />
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor={fid}>{f.label}</Label>
                  {f.hint ? <FieldHint id={hintId}>{f.hint}</FieldHint> : null}
                </div>
              </div>
            );
          if (f.type === "checkboxes") {
            const checked = new Set((f.defaultValue ?? "").split(",").filter(Boolean));
            return (
              <fieldset key={f.name} className={cn("flex flex-col gap-1.5", f.wide && "sm:col-span-2")} aria-describedby={hintId}>
                <legend className="mb-1 text-sm font-medium">{f.label}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  {optionsOf(f).map((o) => (
                    <label key={o.value} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" name={f.name} value={o.value} defaultChecked={checked.has(o.value)} className="size-4" />
                      <span dir="auto">{o.label}</span>
                    </label>
                  ))}
                </div>
                {f.hint ? <FieldHint id={hintId}>{f.hint}</FieldHint> : null}
              </fieldset>
            );
          }
          return (
            <div key={f.name} className={cn("flex flex-col gap-1.5", (f.wide || f.type === "textarea" || f.type === "multiselect") && "sm:col-span-2")}>
              <Label htmlFor={fid}>
                {f.label}
                {f.required ? <span aria-hidden className="ms-0.5 text-destructive">*</span> : null}
              </Label>
              {f.type === "textarea" ? (
                <Textarea
                  id={fid}
                  name={f.name}
                  required={f.required}
                  defaultValue={f.defaultValue}
                  placeholder={f.placeholder}
                  rows={f.rows ?? 4}
                  minLength={f.minLength}
                  maxLength={f.maxLength}
                  dir={f.dir ?? "auto"}
                  aria-describedby={hintId}
                />
              ) : f.type === "multiselect" ? (
                <select
                  id={fid}
                  name={f.name}
                  multiple
                  size={Math.min(8, Math.max(3, optionsOf(f).length))}
                  defaultValue={(f.defaultValue ?? "").split(",").filter(Boolean)}
                  aria-describedby={hintId}
                  className="w-full rounded-field border border-input bg-surface px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  {optionsOf(f).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "select" ? (
                <Select id={fid} name={f.name} required={f.required} defaultValue={f.defaultValue ?? ""} aria-describedby={hintId}>
                  {f.emptyOption !== undefined ? <option value="">{f.emptyOption}</option> : null}
                  {optionsOf(f).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id={fid}
                  name={f.name}
                  type={f.type}
                  required={f.required}
                  defaultValue={f.type === "file" ? undefined : f.defaultValue}
                  placeholder={f.placeholder}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  minLength={f.minLength}
                  maxLength={f.maxLength}
                  accept={f.accept}
                  dir={f.dir ?? (f.type === "text" ? "auto" : undefined)}
                  aria-describedby={hintId}
                  className={f.type === "file" ? "h-auto py-2" : undefined}
                />
              )}
              {f.hint ? <FieldHint id={hintId}>{f.hint}</FieldHint> : null}
            </div>
          );
        })}
      </div>
      <div aria-live="polite">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {done && successMessage ? <Alert tone="success">{successMessage}</Alert> : null}
      </div>
      <div>
        <Button type="submit" variant={variant} disabled={!hydrated || pending} aria-busy={pending || undefined}>
          {pending ? tc("loading") : submitLabel}
        </Button>
      </div>
    </form>
  );
}
