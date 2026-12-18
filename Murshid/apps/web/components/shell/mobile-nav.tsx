"use client";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";

export function MobileNav({ label, children }: { label: string; children: ReactNode }) {
  const pathname = usePathname();
  // Open for one path only: navigating to another page closes the menu without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={label}
        onClick={() => setOpenOn(open ? null : pathname)}
        className="rounded-md p-2 hover:bg-muted"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open ? (
        <div id="mobile-nav" className="fixed inset-x-0 top-14 bottom-0 z-40 overflow-y-auto bg-navy-900 p-4">
          {children}
        </div>
      ) : null}
    </div>
  );
}
