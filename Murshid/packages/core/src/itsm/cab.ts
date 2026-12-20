import type { Tx } from "@murshid/db";
import { CI_CLASSES, itsmRef, newId, RISK_LEVELS, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { hasPermission, requirePermission, withContext, type RequestContext } from "../context";
import { ConflictError, NotFoundError, ValidationError } from "../errors";
import { notify } from "../notifications";
import { nextNumbers } from "../tasks";
import { groupMemberIds, isGroupMember, logActivity, namesFor, requireMember } from "./common";

/**
 * CAB meetings, freeze windows and standard change templates (PLAN 4.4). A meeting has an agenda
 * of changes; members vote on each change (`decideChange`), the outcome lands on the agenda, and
 * the minutes are published after the meeting. Invitations carry a calendar file.
 */

const MeetingSchema = z.object({
  groupId: z.uuid(),
  scheduledAt: z.coerce.date(),
  durationMinutes: z.coerce.number().int().min(15).max(480).default(60),
  location: z.string().trim().max(200).nullable().default(null),
  chairId: z.uuid().nullable().default(null),
  changeIds: z.array(z.uuid()).max(40).default([]),
});
export type MeetingInput = z.input<typeof MeetingSchema>;

async function cabGroup(tx: Tx, groupId: string) {
  const group = await tx.group.findUnique({ where: { id: groupId }, select: { id: true, code: true, kind: true, name: true } });
  if (!group || group.kind !== "cab") throw new ValidationError("Choose a CAB group", { field: "groupId" });
  return group;
}

export async function scheduleMeeting(ctx: RequestContext, raw: MeetingInput, at: Date = new Date()): Promise<{ id: string; number: number }> {
  requirePermission(ctx, "itsm.cab:manage");
  const input = MeetingSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    const group = await cabGroup(tx, input.groupId);
    await requireMember(tx, input.chairId, "chairId");
    const number = await nextNumbers(tx, ctx.tenantId, "cab");
    const id = newId();
    await tx.cabMeeting.create({
      data: {
        id,
        tenantId: ctx.tenantId,
        number,
        groupId: input.groupId,
        emergency: group.code === "ECAB",
        scheduledAt: input.scheduledAt,
        durationMinutes: input.durationMinutes,
        location: input.location,
        chairId: input.chairId ?? ctx.membershipId,
        createdById: ctx.membershipId,
        createdAt: at,
      },
    });
    await setAgenda(tx, ctx, id, input.changeIds);
    await invite(tx, ctx, id);
    return { id, number };
  });
}

async function setAgenda(tx: Tx, ctx: RequestContext, meetingId: string, changeIds: readonly string[]): Promise<void> {
  if (!changeIds.length) return;
  const changes = await tx.changeRequest.findMany({ where: { id: { in: [...changeIds] } }, select: { id: true, type: true, status: true } });
  if (changes.length !== new Set(changeIds).size) throw new ValidationError("Unknown change", { field: "changeIds" });
  const existing = await tx.cabAgendaItem.count({ where: { meetingId } });
  await tx.cabAgendaItem.createMany({
    data: [...new Set(changeIds)].map((changeId, i) => ({ id: newId(), tenantId: ctx.tenantId, meetingId, changeId, position: existing + i })),
    skipDuplicates: true,
  });
}

async function invite(tx: Tx, ctx: RequestContext, meetingId: string): Promise<void> {
  const m = await tx.cabMeeting.findUnique({ where: { id: meetingId } });
  if (!m) return;
  const members = await groupMemberIds(tx, m.groupId);
  const group = await tx.group.findUnique({ where: { id: m.groupId }, select: { name: true } });
  const title = (group?.name as LocalizedText | undefined)?.[ctx.settings.defaultLocale] ?? "";
  await notify(tx, ctx.tenantId, {
    type: "itsm.cab_scheduled",
    recipientIds: members,
    actorId: ctx.membershipId,
    dedupeKey: `cab:${meetingId}:${m.scheduledAt.getTime()}`,
    payload: {
      link: `/itsm/cab/${meetingId}`,
      recordRef: itsmRef("cab", m.number),
      recordTitle: title,
      startsAt: m.scheduledAt.toISOString(),
      endsAt: new Date(m.scheduledAt.getTime() + m.durationMinutes * 60_000).toISOString(),
      ...(m.location ? { location: m.location } : {}),
      timeZone: ctx.settings.timeZone,
    },
  });
}

export async function updateAgenda(ctx: RequestContext, meetingId: string, input: { add?: string[]; remove?: string[] }): Promise<void> {
  requirePermission(ctx, "itsm.cab:manage");
  await withContext(ctx, async (tx) => {
    const m = await tx.cabMeeting.findUnique({ where: { id: meetingId } });
    if (!m) throw new NotFoundError("Meeting");
    if (m.status !== "planned") throw new ConflictError("The agenda of a held or cancelled meeting is fixed");
    if (input.remove?.length) await tx.cabAgendaItem.deleteMany({ where: { meetingId, changeId: { in: input.remove }, outcome: null } });
    if (input.add?.length) await setAgenda(tx, ctx, meetingId, input.add);
  });
}

const MinutesSchema = z.object({
  attendees: z.array(z.uuid()).max(50),
  minutes: z.string().trim().min(1).max(20_000),
  deferred: z.array(z.uuid()).max(40).default([]),
  notes: z.record(z.string(), z.string().trim().max(2000)).default({}),
});

/** Records the meeting as held: attendance, minutes, and deferred agenda items. */
export async function publishMinutes(ctx: RequestContext, meetingId: string, raw: z.input<typeof MinutesSchema>, at: Date = new Date()): Promise<void> {
  requirePermission(ctx, "itsm.cab:manage");
  const input = MinutesSchema.parse(raw);
  await withContext(
    ctx,
    async (tx) => {
      const m = await tx.cabMeeting.findUnique({ where: { id: meetingId } });
      if (!m) throw new NotFoundError("Meeting");
      if (m.status === "cancelled") throw new ConflictError("A cancelled meeting has no minutes");
      for (const id of input.attendees)
        if (!(await isGroupMember(tx, m.groupId, id)) && id !== m.chairId) throw new ValidationError("An attendee is not a member of this board", { field: "attendees" });
      await tx.cabMeeting.update({
        where: { id: meetingId },
        data: { status: "held", attendees: [...new Set(input.attendees)], minutes: input.minutes, minutesPublishedAt: at },
      });
      if (input.deferred.length)
        await tx.cabAgendaItem.updateMany({ where: { meetingId, changeId: { in: input.deferred }, outcome: null }, data: { outcome: "deferred" } });
      for (const [changeId, notes] of Object.entries(input.notes))
        await tx.cabAgendaItem.updateMany({ where: { meetingId, changeId }, data: { notes } });
      const items = await tx.cabAgendaItem.findMany({ where: { meetingId }, select: { changeId: true, outcome: true } });
      for (const item of items)
        await logActivity(tx, ctx.tenantId, {
          recordType: "change",
          recordId: item.changeId,
          kind: "cab",
          data: { meeting: itsmRef("cab", m.number), outcome: item.outcome },
          authorId: ctx.membershipId,
          at,
        });
    },
    { reason: "CAB minutes published" },
  );
}

export async function cancelMeeting(ctx: RequestContext, meetingId: string): Promise<void> {
  requirePermission(ctx, "itsm.cab:manage");
  await withContext(ctx, async (tx) => {
    const m = await tx.cabMeeting.findUnique({ where: { id: meetingId } });
    if (!m) throw new NotFoundError("Meeting");
    if (m.status !== "planned") throw new ConflictError("Only a planned meeting can be cancelled");
    await tx.cabMeeting.update({ where: { id: meetingId }, data: { status: "cancelled" } });
  });
}

export interface MeetingListItem {
  id: string;
  ref: string;
  groupName: LocalizedText;
  emergency: boolean;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  items: number;
  decided: number;
}

export async function listMeetings(ctx: RequestContext, filter: { upcoming?: boolean } = {}, now: Date = new Date()): Promise<MeetingListItem[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.cabMeeting.findMany({
      where: filter.upcoming ? { scheduledAt: { gte: new Date(now.getTime() - 86_400_000) }, status: "planned" } : {},
      orderBy: { scheduledAt: filter.upcoming ? "asc" : "desc" },
      take: 100,
      include: { agenda: { select: { outcome: true } } },
    });
    const groups = await tx.group.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.groupId))] } }, select: { id: true, name: true } });
    const groupName = new Map(groups.map((g) => [g.id, g.name as LocalizedText]));
    return rows.map((r) => ({
      id: r.id,
      ref: itsmRef("cab", r.number),
      groupName: groupName.get(r.groupId) ?? { ar: "", en: "" },
      emergency: r.emergency,
      scheduledAt: r.scheduledAt.toISOString(),
      durationMinutes: r.durationMinutes,
      status: r.status,
      items: r.agenda.length,
      decided: r.agenda.filter((a) => a.outcome).length,
    }));
  });
}

export interface MeetingDetail extends MeetingListItem {
  location: string | null;
  chairName: string | null;
  members: Array<{ id: string; name: string; attended: boolean }>;
  minutes: string | null;
  minutesPublishedAt: string | null;
  agenda: Array<{
    changeId: string;
    ref: string;
    title: string;
    type: string;
    riskLevel: string;
    status: string;
    outcome: string | null;
    notes: string | null;
    votes: Array<{ name: string; decision: string; reason: string | null }>;
  }>;
  canManage: boolean;
}

export async function getMeeting(ctx: RequestContext, id: string): Promise<MeetingDetail> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const m = await tx.cabMeeting.findUnique({
      where: { id },
      include: {
        agenda: {
          orderBy: { position: "asc" },
          include: { change: { select: { id: true, number: true, title: true, type: true, riskLevel: true, status: true, approvals: true } } },
        },
      },
    });
    if (!m) throw new NotFoundError("Meeting");
    const memberIds = await groupMemberIds(tx, m.groupId);
    const voterIds = m.agenda.flatMap((a) => a.change.approvals.map((v) => v.approverId));
    const [names, group] = await Promise.all([
      namesFor(tx, [...memberIds, m.chairId, ...voterIds], []),
      tx.group.findUnique({ where: { id: m.groupId }, select: { name: true } }),
    ]);
    return {
      id: m.id,
      ref: itsmRef("cab", m.number),
      groupName: (group?.name as LocalizedText) ?? { ar: "", en: "" },
      emergency: m.emergency,
      scheduledAt: m.scheduledAt.toISOString(),
      durationMinutes: m.durationMinutes,
      status: m.status,
      items: m.agenda.length,
      decided: m.agenda.filter((a) => a.outcome).length,
      location: m.location,
      chairName: m.chairId ? (names.people.get(m.chairId) ?? null) : null,
      members: memberIds.map((mid) => ({ id: mid, name: names.people.get(mid) ?? "", attended: m.attendees.includes(mid) })),
      minutes: m.minutes,
      minutesPublishedAt: m.minutesPublishedAt?.toISOString() ?? null,
      agenda: m.agenda.map((a) => ({
        changeId: a.changeId,
        ref: itsmRef("change", a.change.number),
        title: a.change.title,
        type: a.change.type,
        riskLevel: a.change.riskLevel,
        status: a.change.status,
        outcome: a.outcome,
        notes: a.notes,
        votes: a.change.approvals
          .filter((v) => v.role === "cab" || v.role === "ecab")
          .map((v) => ({ name: names.people.get(v.approverId) ?? "", decision: v.decision, reason: v.reason })),
      })),
      canManage: hasPermission(ctx, "itsm.cab:manage"),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Freeze windows

const FreezeSchema = z
  .object({
    name: z.object({ ar: z.string().trim().min(1).max(200), en: z.string().trim().min(1).max(200) }),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    ciClasses: z.array(z.enum(CI_CLASSES)).max(CI_CLASSES.length).default([]),
    serviceIds: z.array(z.uuid()).max(50).default([]),
    reason: z.string().trim().max(2000).nullable().default(null),
    allowEmergency: z.boolean().default(true),
  })
  .refine((f) => f.endsAt > f.startsAt, { message: "A freeze must end after it starts", path: ["endsAt"] });
export type FreezeInput = z.input<typeof FreezeSchema>;

export async function saveFreezeWindow(ctx: RequestContext, id: string | null, raw: FreezeInput): Promise<string> {
  requirePermission(ctx, "itsm.cab:manage");
  const input = FreezeSchema.parse(raw);
  return withContext(ctx, async (tx) => {
    if (id) {
      const existing = await tx.freezeWindow.findUnique({ where: { id } });
      if (!existing) throw new NotFoundError("Freeze window");
      await tx.freezeWindow.update({ where: { id }, data: input });
      return id;
    }
    const fid = newId();
    await tx.freezeWindow.create({ data: { id: fid, tenantId: ctx.tenantId, ...input } });
    return fid;
  });
}

export async function deleteFreezeWindow(ctx: RequestContext, id: string): Promise<void> {
  requirePermission(ctx, "itsm.cab:manage");
  await withContext(ctx, async (tx) => {
    await tx.freezeWindow.deleteMany({ where: { id } });
  });
}

// ---------------------------------------------------------------------------------------------
// Standard change templates

const TemplateSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/),
  name: z.object({ ar: z.string().trim().min(1).max(200), en: z.string().trim().min(1).max(200) }),
  description: z.string().trim().max(4000).nullable().default(null),
  category: z.string().trim().min(1).max(60),
  implementationPlan: z.string().trim().min(1).max(8000),
  testPlan: z.string().trim().max(8000).nullable().default(null),
  rollbackPlan: z.string().trim().min(1).max(8000),
  riskLevel: z.enum(RISK_LEVELS).default("low"),
  ciClasses: z.array(z.enum(CI_CLASSES)).max(CI_CLASSES.length).default([]),
  isActive: z.boolean().default(true),
});
export type TemplateInput = z.input<typeof TemplateSchema>;

export async function saveTemplate(ctx: RequestContext, id: string | null, raw: TemplateInput): Promise<string> {
  requirePermission(ctx, "itsm.cab:manage");
  const input = TemplateSchema.parse(raw);
  if (input.riskLevel !== "low") throw new ValidationError("Standard changes are low risk; use a normal change", { field: "riskLevel" });
  return withContext(
    ctx,
    async (tx) => {
      if (id) {
        const existing = await tx.standardChangeTemplate.findUnique({ where: { id } });
        if (!existing) throw new NotFoundError("Template");
        await tx.standardChangeTemplate.update({ where: { id }, data: input });
        return id;
      }
      const tid = newId();
      await tx.standardChangeTemplate.create({ data: { id: tid, tenantId: ctx.tenantId, ...input } });
      return tid;
    },
    { reason: "Standard change template changed" },
  );
}

export interface TemplateView {
  id: string;
  code: string;
  name: LocalizedText;
  description: string | null;
  category: string;
  implementationPlan: string;
  testPlan: string | null;
  rollbackPlan: string;
  riskLevel: string;
  ciClasses: string[];
  isActive: boolean;
  used: number;
}

export async function listTemplates(ctx: RequestContext): Promise<TemplateView[]> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const rows = await tx.standardChangeTemplate.findMany({ orderBy: { code: "asc" }, include: { _count: { select: { changes: true } } } });
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name as LocalizedText,
      description: r.description,
      category: r.category,
      implementationPlan: r.implementationPlan,
      testPlan: r.testPlan,
      rollbackPlan: r.rollbackPlan,
      riskLevel: r.riskLevel,
      ciClasses: r.ciClasses,
      isActive: r.isActive,
      used: r._count.changes,
    }));
  });
}

// ---------------------------------------------------------------------------------------------
// Change calendar

export interface ChangeCalendar {
  changes: Array<{ id: string; ref: string; title: string; type: string; status: string; start: string; end: string; riskLevel: string }>;
  freezes: Array<{ id: string; name: LocalizedText; start: string; end: string; allowEmergency: boolean; ciClasses: string[]; reason: string | null }>;
  meetings: Array<{ id: string; ref: string; start: string; end: string; emergency: boolean }>;
}

/** Scheduled and proposed changes, freeze windows and CAB meetings in a date range. */
export async function changeCalendar(ctx: RequestContext, from: Date, to: Date): Promise<ChangeCalendar> {
  requirePermission(ctx, "itsm.change:read");
  return withContext(ctx, async (tx) => {
    const [changes, freezes, meetings] = await Promise.all([
      tx.changeRequest.findMany({
        where: { plannedStart: { lt: to }, plannedEnd: { gt: from }, status: { notIn: ["draft", "cancelled", "rejected"] } },
        orderBy: { plannedStart: "asc" },
      }),
      tx.freezeWindow.findMany({ where: { startsAt: { lt: to }, endsAt: { gt: from } }, orderBy: { startsAt: "asc" } }),
      tx.cabMeeting.findMany({ where: { scheduledAt: { gte: from, lt: to }, status: { not: "cancelled" } }, orderBy: { scheduledAt: "asc" } }),
    ]);
    return {
      changes: changes.map((c) => ({
        id: c.id,
        ref: itsmRef("change", c.number),
        title: c.title,
        type: c.type,
        status: c.status,
        start: c.plannedStart!.toISOString(),
        end: c.plannedEnd!.toISOString(),
        riskLevel: c.riskLevel,
      })),
      freezes: freezes.map((f) => ({
        id: f.id,
        name: f.name as LocalizedText,
        start: f.startsAt.toISOString(),
        end: f.endsAt.toISOString(),
        allowEmergency: f.allowEmergency,
        ciClasses: f.ciClasses,
        reason: f.reason,
      })),
      meetings: meetings.map((m) => ({
        id: m.id,
        ref: itsmRef("cab", m.number),
        start: m.scheduledAt.toISOString(),
        end: new Date(m.scheduledAt.getTime() + m.durationMinutes * 60_000).toISOString(),
        emergency: m.emergency,
      })),
    };
  });
}
