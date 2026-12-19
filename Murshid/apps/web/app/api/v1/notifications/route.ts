import { listNotifications } from "@murshid/core/notifications";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE } from "@murshid/shared";
import { apiRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

/** The caller's latest notifications and unread count (the bell refreshes from this). */
export const GET = apiRoute(async (req, ctx) => {
  const cookie = req.cookies.get(LOCALE_COOKIE)?.value;
  const locale = cookie && isLocale(cookie) ? cookie : DEFAULT_LOCALE;
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 10, 50);
  return listNotifications(ctx, locale, { limit });
});
