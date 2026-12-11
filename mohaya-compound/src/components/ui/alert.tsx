import * as React from "react";
import { cn } from "@/lib/utils";

export function Alert({ tone = "warning", title, children, className, actions }: {
  tone?: "warning" | "error" | "info";
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md p-4",
        tone === "warning" && "bg-warning-soft",
        tone === "error" && "bg-error-soft",
        tone === "info" && "bg-sage",
        className,
      )}
    >
      <strong className="block">{title}</strong>
      {children ? <div className="text-sm text-muted">{children}</div> : null}
      {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
