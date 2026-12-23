"use client";
import { cn } from "@murshid/ui";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The menu button below the md breakpoint: a navy panel under the header, like the
 * website's own menu. Under motion's floating bar (`floating`) it starts behind the bar. The panel is fixed to the window from the header's bottom
 * edge, so the header must not create a containing block for fixed elements below md (no
 * `backdrop-filter`, `filter` or `transform` there: both shells blur the header from md only).
 * The page behind doesn't scroll while the menu is open.
 */
export function MobileNav({ label, floating = false, children }: { label: string; floating?: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const button = useRef<HTMLButtonElement>(null);
  // Open for one path only: navigating to another page closes the menu without an effect.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [top, setTop] = useState(64);
  const open = openOn === pathname;

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  function toggle() {
    if (open) return setOpenOn(null);
    const header = button.current?.closest("header");
    if (header) setTop(Math.round(header.getBoundingClientRect().bottom));
    setOpenOn(pathname);
  }

  return (
    <div className="shrink-0 md:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="mobile-nav"
        aria-label={label}
        onClick={toggle}
        className="rounded-full p-2 hover:bg-muted"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open ? (
        <div
          id="mobile-nav"
          style={{ top: floating ? top - 32 : top }}
          className={cn(
            "nav-dark fixed inset-x-0 bottom-0 overflow-y-auto overscroll-contain p-4",
            floating ? "-z-10 bg-bar pt-12" : "z-40 bg-brand-navy",
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
