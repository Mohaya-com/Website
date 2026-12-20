import { localDate, localParts, zonedInstant } from "@murshid/shared";

/** Readers for FormData sent by ActionForm. Empty strings count as missing. */
export const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};
export const opt = (form: FormData, name: string): string | null => str(form, name) || null;
export const und = (form: FormData, name: string): string | undefined => str(form, name) || undefined;
export const bool = (form: FormData, name: string): boolean => form.get(name) === "true";
export const list = (form: FormData, name: string): string[] =>
  form
    .getAll(name)
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim());
export const num = (form: FormData, name: string): number | null => {
  const s = str(form, name);
  return s === "" || Number.isNaN(Number(s)) ? null : Number(s);
};
/** Comma, Arabic comma or newline separated values. */
export const csv = (form: FormData, name: string): string[] =>
  str(form, name)
    .split(/[,،\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** A datetime-local value ("2027-03-10T09:30"), read as wall-clock time in the tenant's zone. */
export function localInstant(value: string, timeZone: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  return zonedInstant(m[1]!, Number(m[2]) * 60 + Number(m[3]), timeZone);
}

/** The tenant-local datetime-local value for an instant. */
export function toLocalInput(iso: string | null | undefined, timeZone: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  const p = localParts(d, timeZone);
  return `${localDate(d, timeZone)}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}
