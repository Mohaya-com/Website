"use client";
import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The menu button below the md breakpoint: a panel under the header, navy like the sidebar in the
 * classic look (`dark`), light in motion. The panel is fixed to the window from the header's bottom
 * edge, so the header must not create a containing block for fixed elements below md (no
 * `backdrop-filter`, `filter` or `transform` there: both shells blur the header from md only).
 * The page behind doesn't scroll while the menu is open.
 */
export function MobileNav({ label, dark = false, children }: { label: string; dark?: boolean; children: ReactNode }) {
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
        className="rounded-full p-2 text-navy-900 hover:bg-muted"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>
      {open ? (
        <div
          id="mobile-nav"
          style={{ top }}
          className={
            dark
              ? "nav-dark fixed inset-x-0 bottom-0 z-40 overflow-y-auto overscroll-contain bg-brand-navy p-4"
              : "fixed inset-x-0 bottom-0 z-40 overflow-y-auto overscroll-contain border-t border-border bg-[linear-gradient(180deg,#e9ecf2,#dde2eb)] p-4"
          }
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
