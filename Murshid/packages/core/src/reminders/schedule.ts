import { addDays, daysBetween, localDate, localParts, weekdayOf, zonedInstant } from "@murshid/shared";
import { z } from "zod";

/**
 * Reminder and escalation timing (docs/ARCHITECTURE.md §11). Pure functions: the service
 * stores the plan and the sweepers act on it.
 */

export const DEFAULT_REMINDER_OFFSETS = [7, 3, 1, 0] as const;

export const ESCALATION_RECIPIENT = z.union([
  z.enum(["owner", "reviewer", "manager", "group_lead"]),
  z.string().regex(/^role:[a-z_]+$/),
]);
export type EscalationRecipient = z.infer<typeof ESCALATION_RECIPIENT>;

export const EscalationStepSchema = z.object({
  daysOverdue: z.number().int().min(0).max(365),
  recipients: z.array(ESCALATION_RECIPIENT).min(1).max(6),
});
export type EscalationStep = z.infer<typeof EscalationStepSchema>;

export const EscalationStepsSchema = z
  .array(EscalationStepSchema)
  .min(1)
  .max(8)
  .refine((steps) => steps.every((s, i) => i === 0 || s.daysOverdue > steps[i - 1]!.daysOverdue), {
    message: "Steps must be in increasing order of days overdue",
  });

/** Default chain: +1 day owner and reviewer, +3 the owner's manager, +7 the PMO. */
export const DEFAULT_ESCALATION_STEPS: EscalationStep[] = [
  { daysOverdue: 1, recipients: ["owner", "reviewer"] },
  { daysOverdue: 3, recipients: ["manager"] },
  { daysOverdue: 7, recipients: ["role:pmo"] },
];

export interface Calendar {
  timeZone: string;
  /** Working days, 0 = Sunday. */
  workweek: readonly number[];
  /** Local hour at which reminders and escalations go out. */
  notifyHour: number;
}

/** The working day on or before `date` (reminders never land on a weekend). */
export function workdayOnOrBefore(date: string, workweek: readonly number[]): string {
  if (!workweek.length) return date;
  let d = date;
  for (let i = 0; i < 7 && !workweek.includes(weekdayOf(d)); i++) d = addDays(d, -1);
  return d;
}

export interface PlannedReminder {
  offsetDays: number;
  scheduledFor: Date;
}

/**
 * When to remind the owner of a task due on `dueDate`. A reminder that falls on a weekend moves
 * to the working day before; two offsets that land on the same day become one (the nearer to
 * the due date); reminders already in the past are dropped.
 */
export function planReminders(dueDate: string, offsets: readonly number[], calendar: Calendar, now: Date): PlannedReminder[] {
  const byDay = new Map<string, number>();
  for (const offset of [...new Set(offsets)].filter((o) => o >= 0)) {
    const day = workdayOnOrBefore(addDays(dueDate, -offset), calendar.workweek);
    const kept = byDay.get(day);
    if (kept === undefined || offset < kept) byDay.set(day, offset);
  }
  return [...byDay.entries()]
    .map(([day, offsetDays]) => ({ offsetDays, scheduledFor: zonedInstant(day, calendar.notifyHour * 60, calendar.timeZone) }))
    .filter((r) => r.scheduledFor.getTime() >= now.getTime())
    .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
}

/** Days a task is overdue on the tenant-local date of `now` (0 on the due date, negative before). */
export function daysOverdue(dueDate: string, now: Date, timeZone: string): number {
  return daysBetween(dueDate, localDate(now, timeZone));
}

/**
 * Escalation steps that should have fired by `now`. A step fires on a working day at the notify
 * hour once the task is at least its number of days overdue; a step missed over a weekend fires
 * on the next working day. The caller skips steps that already fired.
 */
export function dueEscalationSteps(
  dueDate: string,
  steps: readonly EscalationStep[],
  calendar: Calendar,
  now: Date,
): number[] {
  const overdue = daysOverdue(dueDate, now, calendar.timeZone);
  if (overdue <= 0) return [];
  const local = localParts(now, calendar.timeZone);
  const workday = !calendar.workweek.length || calendar.workweek.includes(local.weekday);
  if (!workday) return [];
  const pastHour = local.hour >= calendar.notifyHour;
  return steps.flatMap((step, index) =>
    step.daysOverdue > 0 && (overdue > step.daysOverdue || (overdue === step.daysOverdue && pastHour)) ? [index] : [],
  );
}
