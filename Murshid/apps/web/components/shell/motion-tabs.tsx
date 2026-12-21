"use client";
import { cn } from "@murshid/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@murshid/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./nav";
import { NAV_ICONS } from "./nav-icons";
import { isActive } from "./nav-link";

export interface TabLink {
  href: string;
  label: string;
  icon: NavItem["icon"];
}

export interface TabSection {
  /** Absent for the rest of the main navigation. */
  heading?: string;
  items: TabLink[];
}

/**
 * The motion look's navigation: a floating pill bar with the main sections, and «More» for the rest
 * (other sections, administration, platform). The current tab is navy with white text; when the
 * current page is under «More», the «More» button takes that look.
 */
export function MotionTabs({
  label,
  moreLabel,
  tabs,
  more,
}: {
  label: string;
  moreLabel: string;
  tabs: TabLink[];
  more: TabSection[];
}) {
  const pathname = usePathname();
  const moreActive = more.some((s) => s.items.some((i) => isActive(pathname, i.href)));
  const pill =
    "inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors";
  return (
    <nav
      aria-label={label}
      className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-surface p-1 shadow-[0_12px_30px_-14px_rgb(11_31_75/0.25)]"
    >
      {tabs.map((tab) => {
        const active = isActive(pathname, tab.href);
        const Icon = NAV_ICONS[tab.icon];
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(pill, active ? "bg-navy-900 text-white" : "text-navy-900 hover:bg-muted")}
          >
            {active ? <Icon aria-hidden className="size-4" /> : null}
            {tab.label}
          </Link>
        );
      })}
      {more.some((s) => s.items.length > 0) ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(pill, moreActive ? "bg-navy-900 text-white" : "text-navy-900 hover:bg-muted")}
          >
            {moreLabel}
            <ChevronDown aria-hidden className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="max-h-[70vh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto">
            <div className="grid gap-x-2 sm:grid-cols-2">
              {more
                .filter((s) => s.items.length > 0)
                .map((section, i) => (
                  <div key={section.heading ?? i} className={cn(!section.heading && "sm:col-span-2")}>
                    {section.heading ? <DropdownMenuLabel>{section.heading}</DropdownMenuLabel> : null}
                    <div className={cn(!section.heading && "grid sm:grid-cols-2")}>
                      {section.items.map((item) => {
                        const Icon = NAV_ICONS[item.icon];
                        const active = isActive(pathname, item.href);
                        return (
                          <DropdownMenuItem key={item.href} asChild>
                            <Link
                              href={item.href}
                              aria-current={active ? "page" : undefined}
                              className={cn("text-navy-900", active && "bg-gold-50 font-semibold")}
                            >
                              <Icon aria-hidden className={cn("size-4", active ? "text-gold-800" : "text-navy-600")} />
                              {item.label}
                            </Link>
                          </DropdownMenuItem>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </nav>
  );
}
