import { cn } from "@murshid/ui";

/** Maturity level fill, from not started (0) to optimised (5). Text stays readable on each. */
export const LEVEL_STYLES: Record<number, string> = {
  0: "bg-[#f7cfc4] text-[#7d1d0e] border-[#a32a16]/40",
  1: "bg-[#fbdcc0] text-[#7a3a06] border-[#c26a1a]/40",
  2: "bg-[#fbeec2] text-[#6b4a00] border-gold-600",
  3: "bg-[#dce4f1] text-navy-900 border-[#a9bbda]",
  4: "bg-[#a9bbda] text-navy-900 border-[#6d7ea3]",
  5: "bg-navy-800 text-brand-cream border-gold-500",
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
