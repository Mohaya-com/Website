import type { ComponentProps } from "react";
import { cn } from "./cn";

/**
 * Data table primitives. Columns align to the start edge, so they follow the text direction. In the
 * classic look the frame is a dark surface box (styles.css), so cells use semantic colours.
 */
/**
 * A table in a horizontally scrolling frame. Give wide tables a `scrollLabel`: the frame then
 * becomes a named, focusable region so keyboard users can scroll it (axe scrollable-region-focusable).
 */
export function Table({ className, scrollLabel, ...props }: ComponentProps<"table"> & { scrollLabel?: string }) {
  return (
    <div
      className="surface-box relative w-full overflow-x-auto rounded-card border border-border bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      {...(scrollLabel ? { role: "region", "aria-label": scrollLabel, tabIndex: 0 } : {})}
    >
      <table className={cn("w-full border-collapse text-sm", className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-muted text-muted-foreground", className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("divide-y divide-border", className)} {...props} />;
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("hover:bg-row-hover", className)} {...props} />;
}

export function TH({ className, ...props }: ComponentProps<"th">) {
  return (
    <th scope="col" className={cn("px-4 py-3 text-start text-xs font-semibold first:ps-5 last:pe-5", className)} {...props} />
  );
}

export function TD({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("px-4 py-3 align-top first:ps-5 last:pe-5", className)} {...props} />;
}
