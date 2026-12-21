import { cn } from "@murshid/ui";

/** Maturity level fill, from not started (0) to optimised (5). Text stays readable on each. */
export const LEVEL_STYLES: Record<number, string> = {
  0: "bg-red-100 text-red-900 border-red-200",
  1: "bg-orange-100 text-orange-900 border-orange-200",
  2: "bg-amber-100 text-amber-900 border-amber-300",
  3: "bg-gold-100 text-gold-900 border-gold-200",
  4: "bg-gold-200 text-gold-900 border-gold-700",
  5: "bg-gold-800 text-white border-gold-900",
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
