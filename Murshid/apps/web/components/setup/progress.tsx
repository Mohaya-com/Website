import type { ChecklistSummary } from "@murshid/shared";

/** A bar of how many required documents are held or do not apply, with the figures as text. */
export function ChecklistProgress({ summary, label }: { summary: ChecklistSummary; label: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm">{label}</p>
        <p className="ui-num text-2xl">{summary.percent}%</p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={summary.percent}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-accent" style={{ width: `${summary.percent}%` }} />
      </div>
    </div>
  );
}
