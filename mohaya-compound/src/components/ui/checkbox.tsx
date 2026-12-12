import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { label: React.ReactNode; hint?: string }>(
  ({ className, label, hint, id, ...props }, ref) => {
    const autoId = React.useId();
    const cid = id ?? autoId;
    return (
      <label htmlFor={cid} className={cn("flex min-h-11 cursor-pointer items-start gap-3 py-1.5", className)}>
        <span className="relative mt-0.5 grid size-6 shrink-0 place-items-center">
          <input ref={ref} id={cid} type="checkbox" className="peer size-6 cursor-pointer appearance-none rounded-[6px] border border-field-line bg-field checked:border-primary checked:bg-primary" {...props} />
          <Check aria-hidden="true" className="pointer-events-none absolute size-4 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} />
        </span>
        <span className="text-sm">
          {label}
          {hint ? <small className="block text-xs text-muted">{hint}</small> : null}
        </span>
      </label>
    );
  },
);
Checkbox.displayName = "Checkbox";
