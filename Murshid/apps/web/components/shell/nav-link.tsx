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
 * A link in the sidebar and the mobile menu. `onDark` (the classic look's navy sidebar and menu):
 * cream text and gold icons on the logo's navy. Otherwise (motion's mobile menu) navy on a light
 * panel. Either way the current section is a white pill with a gold icon.
 */
export function NavLink({
  item,
  label,
  soonLabel,
  onDark = false,
}: {
  item: NavItem;
  label: string;
  soonLabel: string;
  onDark?: boolean;
}) {
  const pathname = usePathname();
  const Icon = NAV_ICONS[item.icon];
  const active = isActive(pathname, item.href);
  if (item.soon) {
    return (
      <span
        aria-disabled
        className={cn("flex items-center gap-3 rounded-full px-3.5 py-2 text-sm", onDark ? "text-navy-300" : "text-muted-foreground")}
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
        "flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium transition-colors",
        active
          ? "bg-white font-semibold text-navy-900 shadow-[0_6px_16px_-8px_rgb(1_21_61/0.6)]"
          : onDark
            ? "text-brand-cream hover:bg-white/10"
            : "text-navy-900 hover:bg-white/70",
      )}
    >
      <Icon
        aria-hidden
        className={cn("size-4 shrink-0", active ? "text-gold-700" : onDark ? "text-brand-gold" : "text-navy-600")}
      />
      {label}
    </Link>
  );
}
