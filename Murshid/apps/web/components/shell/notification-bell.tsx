"use client";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@murshid/ui/dropdown-menu";
import { Bell } from "lucide-react";

/** In-app notifications arrive in Phase 3; the bell and its empty state are in place. */
export function NotificationBell({ labels }: { labels: { title: string; empty: string } }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-md p-2 hover:bg-muted" aria-label={labels.title}>
        <Bell aria-hidden className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuLabel>{labels.title}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <p className="px-2 py-6 text-center text-sm text-muted-foreground">{labels.empty}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
