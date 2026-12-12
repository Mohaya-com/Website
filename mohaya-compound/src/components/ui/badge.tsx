import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold", {
  variants: {
    tone: {
      neutral: "bg-mist text-ink",
      success: "bg-[#dcefe8] text-[#0f6450]",
      warning: "bg-warning-soft text-[#7a5416]",
      error: "bg-error-soft text-[#9b2f29]",
      info: "bg-sage text-primary",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, className, children }: VariantProps<typeof badgeVariants> & { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn(badgeVariants({ tone }), className)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}
