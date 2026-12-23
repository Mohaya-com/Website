"use client";
import { cn } from "@murshid/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@murshid/ui/dropdown-menu";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { markReadAction } from "@/app/(app)/notifications/actions";

interface Item {
  id: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
}

/**
 * The bell: unread count kept live over Server-Sent Events, the latest notifications on open.
 * Without a stream (e.g. a proxy that buffers), the count still refreshes when the menu opens.
 */
export function NotificationBell() {
  const t = useTranslations("nav");
  const format = useFormatter();
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<Item[] | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/notifications?limit=8", { cache: "no-store" });
      if (!res.ok) return;
      const { data } = (await res.json()) as { data: { items: Item[]; unread: number } };
      setItems(data.items);
      setUnread(data.unread);
    } catch {
      // offline or signed out: keep what we have
    }
  }, []);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/v1/notifications/stream");
    const onUnread = (e: MessageEvent<string>) => {
      try {
        setUnread((JSON.parse(e.data) as { unread: number }).unread);
        setItems(null);
      } catch {
        // ignore malformed events
      }
    };
    source.addEventListener("unread", onUnread as EventListener);
    return () => {
      source.removeEventListener("unread", onUnread as EventListener);
      source.close();
    };
  }, []);

  const open = (item: Item) => {
    if (!item.read) void markReadAction([item.id]).then(() => setUnread((n) => Math.max(0, n - 1)));
    router.push(item.link);
  };

  return (
    <DropdownMenu onOpenChange={(o) => (o ? void load() : undefined)}>
      <DropdownMenuTrigger className="relative rounded-full p-2 hover:bg-muted">
        <Bell aria-hidden className="size-5" />
        <span className="sr-only">
          {t("notifications")}, {t("unreadCount", { count: unread })}
        </span>
        {unread > 0 ? (
          <span
            aria-hidden
            className="absolute -top-0.5 -end-0.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[0.7rem] font-semibold text-white tabular-nums"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>{t("notifications")}</span>
          {unread > 0 ? (
            <button
              type="button"
              className="text-xs font-normal text-accent hover:underline"
              onClick={() =>
                void markReadAction().then(() => {
                  setUnread(0);
                  setItems((list) => list?.map((i) => ({ ...i, read: true })) ?? null);
                })
              }
            >
              {t("markAllRead")}
            </button>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items === null ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">…</p>
        ) : items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">{t("noNotifications")}</p>
        ) : (
          items.map((item) => (
            <DropdownMenuItem key={item.id} onSelect={() => open(item)} className="flex flex-col items-start gap-0.5">
              <span className={cn("text-sm", item.read ? "text-muted-foreground" : "font-medium")} dir="auto">
                {!item.read ? <span className="me-1.5 inline-block size-2 rounded-full bg-gold-800" aria-hidden /> : null}
                {item.title}
              </span>
              <span className="line-clamp-2 text-xs text-muted-foreground" dir="auto">
                {item.body}
              </span>
              <span className="text-xs text-muted-foreground">{format.relativeTime(new Date(item.createdAt))}</span>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <div className="flex justify-between gap-2 px-2 py-1.5 text-sm">
          <Link href="/notifications" className="text-accent hover:underline">
            {t("allNotifications")}
          </Link>
          <Link href="/settings/notifications" className="text-accent hover:underline">
            {t("notificationSettings")}
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
