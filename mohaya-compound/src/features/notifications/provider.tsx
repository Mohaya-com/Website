import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSession } from "@/features/auth/session";
import { fetchUnreadCount, subscribeToNotifications } from "./api";

interface Ctx { unread: number; version: number; refresh: () => void }
const NotificationsContext = createContext<Ctx>({ unread: 0, version: 0, refresh: () => {} });

const POLL_MS = 60_000;

/**
 * Keeps the unread badge current: realtime inserts when available, plus a 60 s poll and a refresh when
 * the tab becomes visible (the fallback when realtime or push is unavailable).
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { state } = useSession();
  const userId = state.status === "signed-in" ? state.context.profile.id : null;
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => {
    if (!userId) return;
    fetchUnreadCount().then(setUnread).catch(() => {});
  }, [userId]);

  useEffect(() => {
    if (!userId) { setUnread(0); return; }
    refresh();
    let unsub = () => {};
    try { unsub = subscribeToNotifications(userId, () => { setVersion((v) => v + 1); refresh(); }); } catch { /* realtime unavailable */ }
    const timer = window.setInterval(refresh, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    const onSwMessage = (e: MessageEvent) => e.data?.type === "push" && (setVersion((v) => v + 1), refresh());
    navigator.serviceWorker?.addEventListener("message", onSwMessage);
    return () => {
      unsub();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
    };
  }, [userId, refresh]);

  const value = useMemo(() => ({ unread, version, refresh }), [unread, version, refresh]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export const useNotifications = () => useContext(NotificationsContext);
