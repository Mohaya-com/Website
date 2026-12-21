"use client";
import { cn } from "@murshid/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./nav";
import { NAV_ICONS } from "./nav-icons";

/** Whether `href` is the current page or one of its sub-pages. */
export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * A link in the classic sidebar and in the mobile menu (both looks): a pill on a light panel, white
 * with a gold icon when it is the current section.
 */
export function NavLink({ item, label, soonLabel }: { item: NavItem; label: string; soonLabel: string }) {
  const pathname = usePathname();
  const Icon = NAV_ICONS[item.icon];
  const active = isActive(pathname, item.href);
  if (item.soon) {
    return (
      <span
        aria-disabled
        className="flex items-center gap-3 rounded-full px-3.5 py-2 text-sm text-muted-foreground"
        title={soonLabel}
      >
        <Icon aria-hidden className="size-4" />
        <span className="flex-1">{label}</span>
        <span className="text-[10px] uppercase tracking-wide">{soonLabel}</span>
      </span>
    );
  }
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium text-navy-900 transition-colors hover:bg-white/70",
        active && "bg-white font-semibold shadow-[0_6px_16px_-8px_rgb(11_31_75/0.35)]",
      )}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", active ? "text-gold-700" : "text-navy-600")} />
      {label}
    </Link>
  );
}
