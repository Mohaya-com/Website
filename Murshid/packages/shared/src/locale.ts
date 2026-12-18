import { z } from "zod";

export const LOCALES = ["ar", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ar";
export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function direction(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

/** Bilingual text stored as jsonb {"ar": "...", "en": "..."}. An empty string means "not provided". */
export const LocalizedTextSchema = z.object({ ar: z.string(), en: z.string() }).strict();
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;

export function lt(ar: string, en: string): LocalizedText {
  return { ar, en };
}

/** Text in the requested locale, falling back to the other locale when empty. */
export function pickText(text: unknown, locale: Locale): string {
  const parsed = LocalizedTextSchema.safeParse(text);
  if (!parsed.success) return "";
  const other: Locale = locale === "ar" ? "en" : "ar";
  return parsed.data[locale] || parsed.data[other];
}

/** Whether the text exists in the requested locale (false means pickText fell back). */
export function hasText(text: unknown, locale: Locale): boolean {
  const parsed = LocalizedTextSchema.safeParse(text);
  return parsed.success && parsed.data[locale].length > 0;
}
