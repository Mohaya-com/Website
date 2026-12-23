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

/** A link in the sidebar and the phone menu, on navy. The current section is a gold pill, as the website marks one. */
export function NavLink({ item, label, soonLabel }: { item: NavItem; label: string; soonLabel: string }) {
  const pathname = usePathname();
  const Icon = NAV_ICONS[item.icon];
  const active = isActive(pathname, item.href);
  if (item.soon) {
    return (
      <span aria-disabled className="flex items-center gap-3 rounded-full px-3.5 py-2 text-sm text-navy-300" title={soonLabel}>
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
        "flex items-center gap-3 rounded-full px-3.5 py-2 font-display text-sm font-medium transition-colors",
        active ? "bg-brand-gold text-navy-900" : "text-brand-cream hover:text-brand-gold",
      )}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", !active && "text-brand-gold")} />
      {label}
    </Link>
  );
}
