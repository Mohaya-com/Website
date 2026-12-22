import { Badge } from "@murshid/ui";
import type { ChecklistState } from "@murshid/shared";
import { CircleCheck, CircleDashed, CircleMinus, CircleX, Clock, UserRound } from "lucide-react";

const VARIANT = {
  approved: "success",
  submitted: "accent",
  draft: "muted",
  exempt: "outline",
  assigned: "default",
  missing: "destructive",
} as const;

const ICON = {
  approved: CircleCheck,
  submitted: Clock,
  draft: CircleDashed,
  exempt: CircleMinus,
  assigned: UserRound,
  missing: CircleX,
} as const;

/** A checklist item's state as a badge with an icon; `label` is the state's name in the user's language. */
export function StateBadge({ state, label, compact }: { state: ChecklistState; label: string; compact?: boolean }) {
  const Icon = ICON[state];
  return (
    <Badge variant={VARIANT[state]} className="gap-1 whitespace-nowrap">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {compact ? <span className="sr-only">{label}</span> : label}
    </Badge>
  );
}
