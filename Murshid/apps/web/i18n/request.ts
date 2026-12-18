import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE } from "@murshid/shared";
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";

/**
 * Locale comes from the NEXT_LOCALE cookie (set by the locale switcher and at sign-in from the
 * user's preference). Arabic is the default. URLs carry no locale prefix.
 */
export default getRequestConfig(async () => {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale = isLocale(value) ? value : DEFAULT_LOCALE;
  return {
    locale,
    messages: (await import(`../messages/${locale}.json`)).default,
    timeZone: "Asia/Riyadh",
    now: new Date(),
  };
});
