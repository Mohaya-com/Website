import type { Tx } from "@murshid/db";
import { ITSM_RECORD_TYPES, lt, newId, type LocalizedText } from "@murshid/shared";
import { z } from "zod";
import { requirePermission, withContext, type RequestContext } from "../context";
import { NotFoundError, ValidationError } from "../errors";

/**
 * Business calendars and SLA policies (PLAN 4.1). Defaults are created on first use: a Sunday to
 * Thursday, 08:00–16:00 Riyadh calendar and incident targets by priority (P1 round the clock).
 * Holidays are entered per year by the Tenant Admin because Eid dates depend on moon sighting.
 */

const HolidaySchema = z.object({ date: z.iso.date(), name: z.object({ ar: z.string().trim().max(100), en: z.string().trim().max(100) }) });

const CalendarSchema = z
  .object({
    code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/),
    name: z.object({ ar: z.string().trim().min(1).max(100), en: z.string().trim().min(1).max(100) }),
    timeZone: z.string().trim().min(1).max(60).refine(validZone, "Unknown time zone"),
    workweek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    dayStart: z.number().int().min(0).max(1439),
    dayEnd: z.number().int().min(1).max(1440),
    holidays: z.array(HolidaySchema).max(100).default([]),
    isDefault: z.boolean().default(false),
  })
  .refine((c) => c.dayEnd > c.dayStart, { message: "Closing time must be after opening time", path: ["dayEnd"] });
export type CalendarInput = z.input<typeof CalendarSchema>;

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const PolicySchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{1,39}$/),
  name: z.object({ ar: z.string().trim().min(1).max(100), en: z.string().trim().min(1).max(100) }),
  recordType: z.enum(ITSM_RECORD_TYPES),
  priorities: z.array(z.number().int().min(1).max(4)).max(4).default([]),
  serviceIds: z.array(z.uuid()).max(50).default([]),
  itemCodes: z.array(z.string().max(60)).max(50).default([]),
  responseMinutes: z.number().int().min(1).max(100_000).nullable().default(null),
  resolutionMinutes: z.number().int().min(1).max(1_000_000),
  calendarId: z.uuid().nullable().default(null),
  pauseStatuses: z.array(z.string().max(40)).max(10).default([]),
  position: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});
export type PolicyInput = z.input<typeof PolicySchema>;

const DEFAULT_POLICIES: Array<Omit<z.output<typeof PolicySchema>, "calendarId" | "serviceIds" | "itemCodes"> & { roundTheClock?: boolean }> = [
  { code: "INC-P1", name: lt("حوادث P1", "P1 incidents"), recordType: "incident", priorities: [1], responseMinutes: 15, resolutionMinutes: 240, pauseStatuses: ["on_hold"], position: 10, isActive: true, roundTheClock: true },
  { code: "INC-P2", name: lt("حوادث P2", "P2 incidents"), recordType: "incident", priorities: [2], responseMinutes: 30, resolutionMinutes: 480, pauseStatuses: ["on_hold"], position: 20, isActive: true },
  { code: "INC-P3", name: lt("حوادث P3", "P3 incidents"), recordType: "incident", priorities: [3], responseMinutes: 120, resolutionMinutes: 1440, pauseStatuses: ["on_hold"], position: 30, isActive: true },
  { code: "INC-P4", name: lt("حوادث P4", "P4 incidents"), recordType: "incident", priorities: [4], responseMinutes: 480, resolutionMinutes: 2400, pauseStatuses: ["on_hold"], position: 40, isActive: true },
  { code: "REQ-STD", name: lt("طلبات الخدمة", "Service requests"), recordType: "request", priorities: [], responseMinutes: null, resolutionMinutes: 2400, pauseStatuses: ["pending_approval"], position: 100, isActive: true },
];

/** Creates the default calendar and policies for a tenant that has none. */
export async function ensureSlaDefaults(tx: Tx, tenantId: string, holidays: Array<{ date: string; name: LocalizedText }> = []): Promise<void> {
  let calendar = await tx.businessCalendar.findFirst({ where: { isDefault: true } });
  if (!calendar) {
    calendar = await tx.businessCalendar.create({
      data: {
        id: newId(),
        tenantId,
        code: "RIYADH-STD",
        name: lt("ساعات العمل – الرياض", "Working hours – Riyadh"),
        timeZone: "Asia/Riyadh",
        workweek: [0, 1, 2, 3, 4],
        dayStart: 480,
        dayEnd: 960,
        holidays,
        isDefault: true,
      },
    });
  }
  if (await tx.slaPolicy.count()) return;
  await tx.slaPolicy.createMany({
    data: DEFAULT_POLICIES.map(({ roundTheClock, ...p }) => ({
      id: newId(),
      tenantId,
      ...p,
      calendarId: roundTheClock ? null : calendar.id,
    })),
  });
}

export interface CalendarView {
  id: string;
  code: string;
  name: LocalizedText;
  timeZone: string;
  workweek: number[];
  dayStart: number;
  dayEnd: number;
  holidays: Array<{ date: string; name: LocalizedText }>;
  isDefault: boolean;
}

export interface PolicyView {
  id: string;
  code: string;
  name: LocalizedText;
  recordType: string;
  priorities: number[];
  serviceIds: string[];
  itemCodes: string[];
  responseMinutes: number | null;
  resolutionMinutes: number;
  calendarId: string | null;
  calendarName: LocalizedText | null;
  pauseStatuses: string[];
  position: number;
  isActive: boolean;
}

export async function slaSettings(ctx: RequestContext): Promise<{ calendars: CalendarView[]; policies: PolicyView[] }> {
  requirePermission(ctx, "itsm.incident:read");
  return withContext(ctx, async (tx) => {
    await ensureSlaDefaults(tx, ctx.tenantId);
    const [calendars, policies] = await Promise.all([
      tx.businessCalendar.findMany({ orderBy: [{ isDefault: "desc" }, { code: "asc" }] }),
      tx.slaPolicy.findMany({ orderBy: [{ recordType: "asc" }, { position: "asc" }], include: { calendar: { select: { name: true } } } }),
    ]);
    return {
      calendars: calendars.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name as LocalizedText,
        timeZone: c.timeZone,
        workweek: c.workweek,
        dayStart: c.dayStart,
        dayEnd: c.dayEnd,
        holidays: (c.holidays as Array<{ date: string; name: LocalizedText }>) ?? [],
        isDefault: c.isDefault,
      })),
      policies: policies.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name as LocalizedText,
        recordType: p.recordType,
        priorities: p.priorities,
        serviceIds: p.serviceIds,
        itemCodes: p.itemCodes,
        responseMinutes: p.responseMinutes,
        resolutionMinutes: p.resolutionMinutes,
        calendarId: p.calendarId,
        calendarName: (p.calendar?.name as LocalizedText | undefined) ?? null,
        pauseStatuses: p.pauseStatuses,
        position: p.position,
        isActive: p.isActive,
      })),
    };
  });
}

export async function saveCalendar(ctx: RequestContext, id: string | null, raw: CalendarInput): Promise<string> {
  requirePermission(ctx, "itsm.sla:manage");
  const input = CalendarSchema.parse(raw);
  const dates = input.holidays.map((h) => h.date);
  if (new Set(dates).size !== dates.length) throw new ValidationError("A holiday date is listed twice", { field: "holidays" });
  return withContext(
    ctx,
    async (tx) => {
      if (input.isDefault) await tx.businessCalendar.updateMany({ where: { isDefault: true, ...(id ? { id: { not: id } } : {}) }, data: { isDefault: false } });
      const data = { ...input, holidays: input.holidays.sort((a, b) => a.date.localeCompare(b.date)) };
      if (id) {
        const existing = await tx.businessCalendar.findUnique({ where: { id } });
        if (!existing) throw new NotFoundError("Calendar");
        await tx.businessCalendar.update({ where: { id }, data });
        return id;
      }
      const newIdValue = newId();
      await tx.businessCalendar.create({ data: { id: newIdValue, tenantId: ctx.tenantId, ...data } });
      return newIdValue;
    },
    { reason: "Business calendar changed" },
  );
}

/** Saves a policy. Running clocks keep their targets; new records use the new policy. */
export async function savePolicy(ctx: RequestContext, id: string | null, raw: PolicyInput): Promise<string> {
  requirePermission(ctx, "itsm.sla:manage");
  const input = PolicySchema.parse(raw);
  return withContext(
    ctx,
    async (tx) => {
      if (input.calendarId) {
        const cal = await tx.businessCalendar.findUnique({ where: { id: input.calendarId }, select: { id: true } });
        if (!cal) throw new ValidationError("Unknown calendar", { field: "calendarId" });
      }
      if (id) {
        const existing = await tx.slaPolicy.findUnique({ where: { id } });
        if (!existing) throw new NotFoundError("SLA policy");
        await tx.slaPolicy.update({ where: { id }, data: input });
        return id;
      }
      const policyId = newId();
      await tx.slaPolicy.create({ data: { id: policyId, tenantId: ctx.tenantId, ...input } });
      return policyId;
    },
    { reason: "SLA policy changed" },
  );
}
