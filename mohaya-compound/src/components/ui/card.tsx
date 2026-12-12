import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg border border-line bg-ivory p-6", className)} {...props} />;
}

export function StatTile({ label, value, tone = "default" }: { label: string; value: React.ReactNode; tone?: "default" | "warning" | "error" }) {
  return (
    <div
      className={cn(
        "rounded-sm p-3",
        tone === "default" && "bg-[#eeeae0]",
        tone === "warning" && "bg-warning-soft",
        tone === "error" && "bg-error-soft",
      )}
    >
      <strong className="num block text-2xl leading-tight">{value}</strong>
      <small className="text-xs text-muted">{label}</small>
    </div>
  );
}
