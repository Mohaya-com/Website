import type { Tx } from "@murshid/db";
import {
  newId,
  parseTenantSettings,
  REASON_MIN_LENGTH,
  type ItsmRecordType,
  type TenantSettings,
} from "@murshid/shared";
import { z } from "zod";
import { membershipNames, type RequestContext } from "../context";
import { ValidationError } from "../errors";

/** Helpers shared by the ITSM services. */

export const ReasonSchema = z.string().trim().min(REASON_MIN_LENGTH).max(2000);
export const OptionalTextSchema = z.string().trim().max(8000).nullable().default(null);

export function systemContext(tenantId: string) {
  return { tenantId, actorType: "system" as const };
}

export async function tenantSettings(tx: Tx, tenantId: string): Promise<TenantSettings> {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  return parseTenantSettings(tenant?.settings);
}

export interface ActivityInput {
  recordType: ItsmRecordType;
  recordId: string;
  /** comment | work_note | status | assignment | update | sla | system */
  kind: string;
  body?: string | null;
  data?: Record<string, unknown> | null;
  authorId?: string | null;
  at?: Date;
}

export async function logActivity(tx: Tx, tenantId: string, input: ActivityInput): Promise<void> {
  await tx.itsmActivity.create({
    data: {
      id: newId(),
      tenantId,
      recordType: input.recordType,
      recordId: input.recordId,
      kind: input.kind,
      body: input.body ?? null,
      data: (input.data ?? undefined) as object | undefined,
      authorId: input.authorId ?? null,
      ...(input.at ? { createdAt: input.at } : {}),
    },
  });
}

export interface ActivityView {
  id: string;
  kind: string;
  body: string | null;
  data: Record<string, unknown> | null;
  authorId: string | null;
  authorName: string | null;
  at: string;
}

export async function activityOf(tx: Tx, recordType: ItsmRecordType, recordId: string): Promise<ActivityView[]> {
  const rows = await tx.itsmActivity.findMany({ where: { recordType, recordId }, orderBy: { createdAt: "asc" } });
  const names = await membershipNames(tx, rows.map((r) => r.authorId));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    body: r.body,
    data: (r.data as Record<string, unknown> | null) ?? null,
    authorId: r.authorId,
    authorName: r.authorId ? (names.get(r.authorId) ?? null) : null,
    at: r.createdAt.toISOString(),
  }));
}

export async function groupMemberIds(tx: Tx, groupId: string | null | undefined, role?: "lead" | "member"): Promise<string[]> {
  if (!groupId) return [];
  const rows = await tx.groupMember.findMany({
    where: { groupId, ...(role ? { role } : {}), membership: { status: "active" } },
    select: { membershipId: true },
  });
  return rows.map((r) => r.membershipId);
}

export async function groupIdByCode(tx: Tx, code: string): Promise<string | null> {
  const group = await tx.group.findFirst({ where: { code }, select: { id: true } });
  return group?.id ?? null;
}

export async function isGroupMember(tx: Tx, groupId: string | null | undefined, membershipId: string | null | undefined): Promise<boolean> {
  if (!groupId || !membershipId) return false;
  return !!(await tx.groupMember.findUnique({ where: { groupId_membershipId: { groupId, membershipId } } }));
}

/** Active holders of a system role, tenant-wide. */
export async function roleHolders(tx: Tx, roleKey: string): Promise<string[]> {
  const rows = await tx.roleAssignment.findMany({
    where: { role: { key: roleKey }, membership: { status: "active" } },
    select: { membershipId: true },
  });
  return [...new Set(rows.map((r) => r.membershipId))];
}

/** Checks that a membership exists and is active in the tenant (RLS limits the lookup). */
export async function requireMember(tx: Tx, membershipId: string | null | undefined, field: string): Promise<void> {
  if (!membershipId) return;
  const m = await tx.tenantMembership.findUnique({ where: { id: membershipId }, select: { status: true } });
  if (!m || m.status !== "active") throw new ValidationError("Unknown or inactive person", { field });
}

export async function requireGroup(tx: Tx, groupId: string | null | undefined, field: string): Promise<void> {
  if (!groupId) return;
  const g = await tx.group.findUnique({ where: { id: groupId }, select: { id: true } });
  if (!g) throw new ValidationError("Unknown group", { field });
}

export async function actorName(tx: Tx, ctx: RequestContext): Promise<string | undefined> {
  if (!ctx.membershipId) return undefined;
  return (await membershipNames(tx, [ctx.membershipId])).get(ctx.membershipId);
}

/** People and group names for a page, in one round trip each. */
export async function namesFor(tx: Tx, membershipIds: Array<string | null | undefined>, groupIds: Array<string | null | undefined>) {
  const people = await membershipNames(tx, membershipIds);
  const wanted = [...new Set(groupIds.filter((g): g is string => !!g))];
  const groups = wanted.length
    ? await tx.group.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true } })
    : [];
  return { people, groups: new Map(groups.map((g) => [g.id, { code: g.code, name: g.name as { ar: string; en: string } }])) };
}

/** Escapes a user search term for a LIKE pattern. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
