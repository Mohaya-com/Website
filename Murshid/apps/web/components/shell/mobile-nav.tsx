"use client";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

/** The menu button below the md breakpoint, in both looks: a light panel under the header. */
export function MobileNav({ label, children }: { label: string; children: ReactNode }) {
  const pathname = usePathname();
  // Open for one path only: navigating to another page closes the menu without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  return (
    <div className="shrink-0 md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={label}
        onClick={() => setOpenOn(open ? null : pathname)}
        className="rounded-full p-2 text-navy-900 hover:bg-muted"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open ? (
        <div
          id="mobile-nav"
          className="fixed inset-x-0 top-16 bottom-0 z-40 overflow-y-auto border-t border-border bg-[linear-gradient(180deg,#e9ecf2,#dde2eb)] p-4"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
