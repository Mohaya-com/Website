import { isLocale, pickText, type Locale } from "@murshid/shared";
import { getLocale } from "next-intl/server";

export async function currentLocale(): Promise<Locale> {
  const l = await getLocale();
  return isLocale(l) ? l : "ar";
}

/** Server-side helper: picks the current locale's text from a { ar, en } value. */
export async function textPicker(): Promise<(value: unknown) => string> {
  const locale = await currentLocale();
  return (value: unknown) => pickText(value, locale);
}
