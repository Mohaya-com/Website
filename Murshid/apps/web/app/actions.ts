"use server";
import { resolveContext } from "@murshid/core";
import { recordAuthEvent } from "@murshid/core/auth";
import { db } from "@murshid/db";
import { isLocale, isTheme, LOCALE_COOKIE, THEME_COOKIE } from "@murshid/shared";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { currentSession, requestMeta, TENANT_COOKIE } from "@/lib/context";

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.APP_URL?.startsWith("https://") ?? false,
  path: "/",
};

export async function setLocaleAction(formData: FormData): Promise<void> {
  const locale = formData.get("locale");
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, {
    ...cookieOptions,
    httpOnly: false,
    maxAge: 365 * 24 * 3600,
  });
  const session = await currentSession();
  if (session) await db("app").user.update({ where: { id: session.userId }, data: { locale } });
  const back = formData.get("back");
  redirect(typeof back === "string" && back.startsWith("/") && !back.startsWith("//") ? back : "/dashboard");
}

/** After sign-in: switch the UI to the language and look saved on the user's profile, if any. */
export async function applyUserPreferencesAction(): Promise<void> {
  const session = await currentSession();
  const jar = await cookies();
  const locale = session?.user.locale;
  if (isLocale(locale)) jar.set(LOCALE_COOKIE, locale, { ...cookieOptions, httpOnly: false, maxAge: 365 * 24 * 3600 });
  const theme = session?.user.theme;
  if (isTheme(theme)) jar.set(THEME_COOKIE, theme, { ...cookieOptions, maxAge: 365 * 24 * 3600 });
}

/**
 * Switches between the classic and motion looks (ADR 0030): a cookie, so the server renders the
 * chosen look before the first paint on this device, and the user's profile, so it follows them
 * to the next device they sign in on.
 */
export async function setThemeAction(theme: string): Promise<void> {
  if (!isTheme(theme)) return;
  (await cookies()).set(THEME_COOKIE, theme, { ...cookieOptions, maxAge: 365 * 24 * 3600 });
  const session = await currentSession();
  if (session) await db("app").user.update({ where: { id: session.userId }, data: { theme } });
}

/** Switches the active tenant after re-checking membership (or an active break-glass grant). */
export async function switchTenantAction(formData: FormData): Promise<void> {
  const tenantId = String(formData.get("tenantId") ?? "");
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const meta = await requestMeta();
  const ctx = await resolveContext({
    userId: session.userId,
    tenantId,
    requestId: meta.requestId,
    clientIp: meta.clientIp,
    userAgent: meta.userAgent,
  });
  if (!ctx) redirect("/select-tenant?invalid=1");
  (await cookies()).set(TENANT_COOKIE, ctx.tenantId, { ...cookieOptions, maxAge: 30 * 24 * 3600 });
  await recordAuthEvent({
    userId: session.userId,
    tenantId: ctx.tenantId,
    action: "auth.tenant_switched",
    clientIp: meta.clientIp,
    userAgent: meta.userAgent,
    metadata: { breakGlass: ctx.breakGlassGrantId !== null },
  });
  redirect("/dashboard");
}

export async function clearTenantAction(): Promise<void> {
  (await cookies()).delete(TENANT_COOKIE);
}
