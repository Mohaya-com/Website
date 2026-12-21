"use client";
import { cn } from "@murshid/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** The ITSM section's sub-navigation; scrolls sideways on small screens. */
export function ItsmTabs({ label, items }: { label: string; items: Array<{ href: string; label: string }> }) {
  const pathname = usePathname();
  const active = (href: string) => (href === "/itsm" ? pathname === "/itsm" : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav aria-label={label} className="relative -mx-1 mb-6 overflow-x-auto border-b border-border">
      <ul className="flex min-w-max gap-1 px-1">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active(item.href) ? "page" : undefined}
              className={cn(
                "inline-block border-b-2 px-3 py-2 text-sm whitespace-nowrap",
                active(item.href) ? "border-gold-800 font-medium text-gold-900" : "border-transparent text-muted-foreground hover:text-navy-900",
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
