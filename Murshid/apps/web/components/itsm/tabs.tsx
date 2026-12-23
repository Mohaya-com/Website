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

export interface ItsmTabGroup {
  key: string;
  heading: string;
  items: Array<{ href: string; label: string }>;
}

/**
 * The ITSM section's sub-navigation. Fifteen pages don't fit one row, so they are grouped and every link
 * stays in view: from md up the groups sit side by side and wrap; on a phone one button names the current
 * page and opens the same groups.
 */
export function ItsmTabs({ label, groups }: { label: string; groups: ItsmTabGroup[] }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/itsm" ? pathname === "/itsm" : pathname === href || pathname.startsWith(`${href}/`));
  const current = groups.flatMap((g) => g.items).find((item) => active(item.href)) ?? groups[0]?.items[0];

  return (
    <nav aria-label={label} className="mb-6">
      <div className="hidden flex-wrap gap-x-8 gap-y-3 border-b border-border pb-4 md:flex">
        {groups.map((group) => (
          <div key={group.key} className="flex flex-col gap-1.5">
            <p id={`itsm-group-${group.key}`} className="px-3 text-xs font-semibold text-muted-foreground">
              {group.heading}
            </p>
            <ul aria-labelledby={`itsm-group-${group.key}`} className="flex flex-wrap gap-1">
              {group.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active(item.href) ? "page" : undefined}
                    className={cn(
                      "inline-flex rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition-colors",
                      active(item.href) ? "bg-primary font-medium text-primary-foreground" : "text-navy-900 hover:bg-row-hover",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="md:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger className="flex w-full items-center justify-between gap-2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-medium text-navy-900">
            <span className="min-w-0 truncate">
              <span className="sr-only">{label}: </span>
              {current?.label}
            </span>
            <ChevronDown aria-hidden className="size-4 shrink-0" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-[70vh] w-[calc(100vw-2rem)] overflow-y-auto">
            {groups.map((group) => (
              <div key={group.key}>
                <DropdownMenuLabel>{group.heading}</DropdownMenuLabel>
                {group.items.map((item) => (
                  <DropdownMenuItem key={item.href} asChild>
                    <Link
                      href={item.href}
                      aria-current={active(item.href) ? "page" : undefined}
                      className={cn("text-navy-900", active(item.href) && "bg-gold-50 font-semibold")}
                    >
                      {item.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
