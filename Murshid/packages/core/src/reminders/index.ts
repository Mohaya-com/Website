import { withTenant, type Tx } from "@murshid/db";
import {
  isoDate,
  isOpenTask,
  newId,
  OPEN_TASK_STATUSES,
  parseTenantSettings,
  type LocalizedText,
  type TaskPriority,
  type TaskStatus,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { requirePermission, withContext, type RequestContext } from "../context";
import { ForbiddenError } from "@murshid/shared";
import { NotFoundError } from "../errors";
import { notify } from "../notifications";
import {
  DEFAULT_ESCALATION_STEPS,
  DEFAULT_REMINDER_OFFSETS,
  dueEscalationSteps,
  EscalationStepsSchema,
  planReminders,
  type Calendar,
  type EscalationRecipient,
  type EscalationStep,
} from "./schedule";

export * from "./schedule";

/**
 * Reminders and escalations (docs/ARCHITECTURE.md §11). Reminders are rows planned from the
 * task's due date and regenerated whenever it changes; escalations are recorded once per task,
 * step and due date. Both are swept by the worker with SKIP LOCKED and notify through the
 * notification pipeline, which makes every send idempotent.
 */

export function calendarOf(settings: TenantSettings): Calendar {
  return { timeZone: settings.timeZone, workweek: settings.workweek, notifyHour: settings.tasks.notifyHour };
}

export interface ReminderTask {
  id: string;
  ownerId: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: Date | null;
}

async function reminderOffsets(tx: Tx, priority: TaskPriority): Promise<number[]> {
  const policies = await tx.reminderPolicy.findMany({ where: { OR: [{ priority }, { priority: null }] } });
  const policy = policies.find((p) => p.priority === priority) ?? policies.find((p) => p.priority === null);
  return policy?.offsetDays ?? [...DEFAULT_REMINDER_OFFSETS];
}

/** Replaces a task's unsent reminders with a fresh plan (call after any change to the task). */
export async function syncReminders(
  tx: Tx,
  ctx: { tenantId: string; settings: TenantSettings },
  task: ReminderTask,
  now: Date = new Date(),
): Promise<number> {
  await tx.reminder.deleteMany({ where: { taskId: task.id, sentAt: null } });
  if (!task.ownerId || !task.dueDate || !isOpenTask(task.status) || task.status === "backlog") return 0;
  const dueDate = isoDate(task.dueDate);
  const plan = planReminders(dueDate, await reminderOffsets(tx, task.priority), calendarOf(ctx.settings), now);
  if (!plan.length) return 0;
  const created = await tx.reminder.createMany({
    data: plan.map((p) => ({
      id: newId(),
      tenantId: ctx.tenantId,
      taskId: task.id,
      membershipId: task.ownerId!,
      offsetDays: p.offsetDays,
      dueDate: task.dueDate!,
      scheduledFor: p.scheduledFor,
    })),
    skipDuplicates: true,
  });
  return created.count;
}

function systemContext(tenantId: string) {
  return { tenantId, actorType: "system" as const };
}

async function tenantSettings(tx: Tx, tenantId: string): Promise<TenantSettings> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  return parseTenantSettings(tenant?.settings);
}

/** Sends due reminders for one tenant. Several workers can run it at once. */
export async function sweepReminders(tenantId: string, now: Date = new Date(), limit = 200): Promise<number> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const due = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM app.reminder WHERE sent_at IS NULL AND scheduled_for <= ${now}
         ORDER BY scheduled_for LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      if (!due.length) return 0;
      const reminders = await tx.reminder.findMany({
        where: { id: { in: due.map((d) => d.id) } },
        include: { task: { select: { id: true, number: true, title: true, status: true, ownerId: true, dueDate: true } } },
      });
      let sent = 0;
      for (const r of reminders) {
        const t = r.task;
        const current =
          isOpenTask(t.status as TaskStatus) && t.ownerId === r.membershipId && t.dueDate && isoDate(t.dueDate) === isoDate(r.dueDate);
        if (current) {
          sent += await notify(tx, tenantId, {
            type: "task.reminder",
            recipientIds: [r.membershipId],
            dedupeKey: `reminder:${r.id}`,
            payload: {
              link: `/tasks/${t.id}`,
              taskNumber: t.number,
              taskTitle: t.title as LocalizedText,
              dueDate: isoDate(r.dueDate),
              daysLeft: r.offsetDays,
            },
          });
        }
        await tx.reminder.update({ where: { id: r.id }, data: { sentAt: now } });
      }
      return sent;
    },
    { timeoutMs: 60_000 },
  );
}

async function escalationSteps(tx: Tx, priority: TaskPriority): Promise<EscalationStep[]> {
  const rules = await tx.escalationRule.findMany({ where: { OR: [{ priority }, { priority: null }] } });
  const rule = rules.find((r) => r.priority === priority) ?? rules.find((r) => r.priority === null);
  const parsed = EscalationStepsSchema.safeParse(rule?.steps);
  return parsed.success ? parsed.data : DEFAULT_ESCALATION_STEPS;
}

/** Holders of a system role tenant-wide (escalation to "role:pmo" and similar). */
async function roleHolders(tx: Tx, roleKey: string): Promise<string[]> {
  const rows = await tx.roleAssignment.findMany({
    where: { scopeType: "tenant", role: { key: roleKey }, membership: { status: "active" } },
    select: { membershipId: true },
  });
  return [...new Set(rows.map((r) => r.membershipId))];
}

export interface EscalationTarget {
  ownerId: string | null;
  reviewerId: string | null;
  groupId: string | null;
}

export async function resolveRecipients(
  tx: Tx,
  task: EscalationTarget,
  kinds: readonly EscalationRecipient[],
): Promise<string[]> {
  const out = new Set<string>();
  for (const kind of kinds) {
    if (kind === "owner" && task.ownerId) out.add(task.ownerId);
    else if (kind === "reviewer" && task.reviewerId) out.add(task.reviewerId);
    else if (kind === "manager" && task.ownerId) {
      const owner = await tx.tenantMembership.findUnique({ where: { id: task.ownerId }, select: { managerId: true } });
      if (owner?.managerId) out.add(owner.managerId);
    } else if (kind === "group_lead" && task.groupId) {
      const leads = await tx.groupMember.findMany({ where: { groupId: task.groupId, role: "lead" }, select: { membershipId: true } });
      for (const l of leads) out.add(l.membershipId);
    } else if (kind.startsWith("role:")) {
      for (const id of await roleHolders(tx, kind.slice(5))) out.add(id);
    }
  }
  return [...out];
}

/** Fires escalation steps for overdue tasks of one tenant. Each step fires once per due date. */
export async function sweepEscalations(tenantId: string, now: Date = new Date(), limit = 500): Promise<number> {
  return withTenant(
    systemContext(tenantId),
    async (tx) => {
      const settings = await tenantSettings(tx, tenantId);
      const calendar = calendarOf(settings);
      const tasks = await tx.task.findMany({
        where: { status: { in: [...OPEN_TASK_STATUSES] }, dueDate: { lt: now } },
        select: {
          id: true,
          number: true,
          title: true,
          priority: true,
          dueDate: true,
          ownerId: true,
          reviewerId: true,
          groupId: true,
          escalations: { select: { stepIndex: true, dueDate: true } },
        },
        orderBy: { dueDate: "asc" },
        take: limit,
      });
      let fired = 0;
      for (const task of tasks) {
        const dueDate = isoDate(task.dueDate!);
        const steps = await escalationSteps(tx, task.priority as TaskPriority);
        const already = new Set(task.escalations.filter((e) => isoDate(e.dueDate) === dueDate).map((e) => e.stepIndex));
        for (const index of dueEscalationSteps(dueDate, steps, calendar, now)) {
          if (already.has(index)) continue;
          const step = steps[index]!;
          const recipientIds = await resolveRecipients(tx, task, step.recipients);
          // ON CONFLICT: another worker may have fired the same step a moment ago.
          const inserted = await tx.$queryRaw<Array<{ id: string }>>`
            INSERT INTO app.escalation (id, tenant_id, task_id, step_index, days_overdue, due_date, recipient_ids, recipient_kinds, triggered_at)
            VALUES (${newId()}::uuid, ${tenantId}::uuid, ${task.id}::uuid, ${index}, ${step.daysOverdue}, ${task.dueDate}::date,
                    ${recipientIds}::uuid[], ${step.recipients as string[]}::text[], ${now})
            ON CONFLICT (task_id, step_index, due_date) DO NOTHING RETURNING id`;
          if (!inserted.length) continue;
          fired += 1;
          await notify(tx, tenantId, {
            type: "task.escalated",
            recipientIds,
            dedupeKey: `escalation:${inserted[0]!.id}`,
            payload: {
              link: `/tasks/${task.id}`,
              taskNumber: task.number,
              taskTitle: task.title as LocalizedText,
              dueDate,
              daysOverdue: step.daysOverdue,
            },
          });
        }
      }
      return fired;
    },
    { timeoutMs: 120_000 },
  );
}

// ---------------------------------------------------------------------------------------------
// Reading and acknowledging (web)

export interface EscalationView {
  id: string;
  stepIndex: number;
  daysOverdue: number;
  dueDate: string;
  recipientKinds: string[];
  recipientIds: string[];
  triggeredAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedById: string | null;
}

export async function escalationTrail(tx: Tx, taskId: string): Promise<EscalationView[]> {
  const rows = await tx.escalation.findMany({ where: { taskId }, orderBy: { triggeredAt: "asc" } });
  return rows.map((r) => ({
    id: r.id,
    stepIndex: r.stepIndex,
    daysOverdue: r.daysOverdue,
    dueDate: isoDate(r.dueDate),
    recipientKinds: r.recipientKinds,
    recipientIds: r.recipientIds,
    triggeredAt: r.triggeredAt,
    acknowledgedAt: r.acknowledgedAt,
    acknowledgedById: r.acknowledgedById,
  }));
}

/** A recipient confirms they have seen an escalation (recorded in the audit trail). */
export async function acknowledgeEscalation(ctx: RequestContext, escalationId: string): Promise<void> {
  // Being a recipient is the permission: a manager may have no task:read of their own.
  await withContext(ctx, async (tx) => {
    const e = await tx.escalation.findUnique({ where: { id: escalationId } });
    if (!e) throw new NotFoundError("Escalation");
    if (!ctx.membershipId || !e.recipientIds.includes(ctx.membershipId)) {
      throw new ForbiddenError("task:read");
    }
    if (e.acknowledgedAt) return;
    await tx.escalation.update({
      where: { id: escalationId },
      data: { acknowledgedAt: new Date(), acknowledgedById: ctx.membershipId },
    });
  });
}

export async function upcomingReminders(tx: Tx, taskId: string) {
  return tx.reminder.findMany({
    where: { taskId },
    orderBy: { scheduledFor: "asc" },
    select: { id: true, membershipId: true, offsetDays: true, scheduledFor: true, sentAt: true },
  });
}

// ---------------------------------------------------------------------------------------------
// Policies (Tenant Admin)

export const ReminderPolicySchema = z.object({
  priority: z.enum(["low", "medium", "high", "critical"]).nullable(),
  offsetDays: z.array(z.number().int().min(0).max(90)).min(1).max(10),
});

export async function saveReminderPolicy(ctx: RequestContext, raw: z.input<typeof ReminderPolicySchema>): Promise<void> {
  requirePermission(ctx, "settings:manage");
  const input = ReminderPolicySchema.parse(raw);
  const offsetDays = [...new Set(input.offsetDays)].sort((a, b) => b - a);
  await withContext(ctx, async (tx) => {
    const existing = await tx.reminderPolicy.findFirst({ where: { priority: input.priority } });
    if (existing) await tx.reminderPolicy.update({ where: { id: existing.id }, data: { offsetDays } });
    else await tx.reminderPolicy.create({ data: { id: newId(), tenantId: ctx.tenantId, priority: input.priority, offsetDays } });
  });
}

export const EscalationRuleSchema = z.object({
  priority: z.enum(["low", "medium", "high", "critical"]).nullable(),
  steps: EscalationStepsSchema,
});

export async function saveEscalationRule(ctx: RequestContext, raw: z.input<typeof EscalationRuleSchema>): Promise<void> {
  requirePermission(ctx, "settings:manage");
  const input = EscalationRuleSchema.parse(raw);
  await withContext(ctx, async (tx) => {
    const existing = await tx.escalationRule.findFirst({ where: { priority: input.priority } });
    if (existing) await tx.escalationRule.update({ where: { id: existing.id }, data: { steps: input.steps } });
    else await tx.escalationRule.create({ data: { id: newId(), tenantId: ctx.tenantId, priority: input.priority, steps: input.steps } });
  });
}

export async function reminderSettings(ctx: RequestContext) {
  requirePermission(ctx, "task:read");
  return withContext(ctx, async (tx) => {
    const [policies, rules] = [await tx.reminderPolicy.findMany(), await tx.escalationRule.findMany()];
    const defaultPolicy = policies.find((p) => p.priority === null);
    const defaultRule = rules.find((r) => r.priority === null);
    const parsed = EscalationStepsSchema.safeParse(defaultRule?.steps);
    return {
      reminderOffsets: defaultPolicy?.offsetDays ?? [...DEFAULT_REMINDER_OFFSETS],
      escalationSteps: parsed.success ? parsed.data : DEFAULT_ESCALATION_STEPS,
      overrides: policies.filter((p) => p.priority !== null).map((p) => ({ priority: p.priority!, offsetDays: p.offsetDays })),
    };
  });
}
