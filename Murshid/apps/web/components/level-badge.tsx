import { cn } from "@murshid/ui";

/** Maturity level fill, from not started (0) to optimised (5). Text stays readable on each. */
export const LEVEL_STYLES: Record<number, string> = {
  0: "bg-red-100 text-red-900 border-red-200",
  1: "bg-orange-100 text-orange-900 border-orange-200",
  2: "bg-amber-100 text-amber-900 border-amber-300",
  3: "bg-teal-100 text-teal-800 border-teal-200",
  4: "bg-teal-200 text-teal-800 border-teal-500",
  5: "bg-teal-700 text-white border-teal-800",
};

export function levelStyle(level: number | null): string {
  if (level == null) return "border-dashed border-border bg-surface text-muted-foreground";
  return LEVEL_STYLES[Math.max(0, Math.min(5, Math.floor(level)))]!;
}

export function LevelBadge({
  level,
  label,
  className,
}: {
  level: number | null;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-8 items-center justify-center rounded-sm border px-1.5 py-0.5 text-xs font-semibold tabular-nums",
        levelStyle(level),
        className,
      )}
    >
      {label}
    </span>
  );
}
