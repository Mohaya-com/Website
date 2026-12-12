import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "min-h-12 w-full rounded-sm border border-field-line bg-field px-3 py-2.5 text-ink placeholder:text-muted/70",
        "aria-[invalid=true]:border-error aria-[invalid=true]:bg-error-soft/40",
        "disabled:opacity-60",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "min-h-28 w-full rounded-sm border border-field-line bg-field px-3 py-2.5 text-ink",
        "aria-[invalid=true]:border-error",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";
