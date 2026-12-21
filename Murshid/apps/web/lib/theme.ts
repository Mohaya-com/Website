import { themeOf, THEME_COOKIE, type Theme } from "@murshid/shared";
import { cookies } from "next/headers";

/** The look to render for this request (ADR 0030): the device's saved choice, else the default. */
export async function currentTheme(): Promise<Theme> {
  return themeOf((await cookies()).get(THEME_COOKIE)?.value);
}
