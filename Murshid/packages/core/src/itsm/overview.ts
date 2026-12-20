import type { LocalizedText, Permission } from "@murshid/shared";
import { ITSM_PERMISSIONS, OPEN_CHANGE_STATUSES, OPEN_INCIDENT_STATUSES, OPEN_PROBLEM_STATUSES, OPEN_REQUEST_STATUSES } from "@murshid/shared";
import { hasPermission, membershipNames, withContext, type RequestContext } from "../context";
import { ForbiddenError } from "../errors";

/**
 * What the ITSM pages share: the choices for people, groups and services in forms, and the
 * overview numbers. Each section of the overview is filled only for those who may read it.
 */


export function canUseItsm(ctx: RequestContext): boolean {
  return ITSM_PERMISSIONS.some((p) => hasPermission(ctx, p));
}

export interface ItsmOptions {
  groups: Array<{ id: string; code: string; kind: string; name: LocalizedText; memberIds: string[] }>;
  people: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
}

/** Form choices: active people, assignment groups and CABs with their members, business services. */
export async function itsmOptions(ctx: RequestContext): Promise<ItsmOptions> {
  if (!canUseItsm(ctx)) throw new ForbiddenError("itsm.incident:read");
  return withContext(ctx, async (tx) => {
    const [groups, members, services] = await Promise.all([
      tx.group.findMany({
        where: { kind: { in: ["assignment_group", "cab", "committee"] } },
        select: { id: true, code: true, kind: true, name: true, members: { where: { membership: { status: "active" } }, select: { membershipId: true } } },
        orderBy: { code: "asc" },
      }),
      tx.tenantMembership.findMany({ where: { status: "active" }, select: { id: true } }),
      tx.configurationItem.findMany({ where: { ciClass: "business_service", status: { not: "retired" } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    const names = await membershipNames(tx, members.map((m) => m.id));
    return {
      groups: groups.map((g) => ({ id: g.id, code: g.code, kind: g.kind, name: g.name as LocalizedText, memberIds: g.members.map((m) => m.membershipId) })),
      people: [...names.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      services,
    };
  });
}

export interface ItsmOverview {
  incidents: { open: number; byPriority: Record<string, number>; major: number; atRisk: number; breached: number; unassigned: number } | null;
  problems: { open: number; knownErrors: number } | null;
  changes: { open: number; awaitingCab: number; next7Days: number; emergencyThisMonth: number } | null;
  requests: { open: number; pendingApproval: number; breached: number } | null;
  patches: { open: number; overdue: number; exceptionsPending: number } | null;
  cmdb: { total: number; noOwner: number } | null;
  mine: { incidents: number; requests: number };
}

export async function itsmOverview(ctx: RequestContext, now: Date = new Date()): Promise<ItsmOverview> {
  if (!canUseItsm(ctx)) throw new ForbiddenError("itsm.incident:read");
  const can = (p: Permission) => hasPermission(ctx, p);
  return withContext(ctx, async (tx) => {
    const openIncidents = { status: { in: [...OPEN_INCIDENT_STATUSES] } };
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const incidents = can("itsm.incident:read")
      ? await (async () => {
          const [byPriority, major, unassigned, openIds] = await Promise.all([
            tx.incident.groupBy({ by: ["priority"], where: openIncidents, _count: { _all: true } }),
            tx.incident.count({ where: { ...openIncidents, major: true } }),
            tx.incident.count({ where: { ...openIncidents, assigneeId: null } }),
            tx.incident.findMany({ where: openIncidents, select: { id: true } }),
          ]);
          const ids = openIds.map((i) => i.id);
          const [atRisk, breached] = ids.length
            ? await Promise.all([
                tx.slaTimer.count({ where: { recordType: "incident", recordId: { in: ids }, stoppedAt: null, atRisk: true, breached: false } }),
                tx.slaTimer.count({ where: { recordType: "incident", recordId: { in: ids }, stoppedAt: null, breached: true } }),
              ])
            : [0, 0];
          return {
            open: ids.length,
            byPriority: Object.fromEntries(byPriority.map((p) => [`P${p.priority}`, p._count._all])),
            major,
            atRisk,
            breached,
            unassigned,
          };
        })()
      : null;

    const problems = can("itsm.problem:read")
      ? {
          open: await tx.problem.count({ where: { status: { in: [...OPEN_PROBLEM_STATUSES] } } }),
          knownErrors: await tx.knownError.count({ where: { status: "published" } }),
        }
      : null;

    const changes = can("itsm.change:read")
      ? {
          open: await tx.changeRequest.count({ where: { status: { in: [...OPEN_CHANGE_STATUSES] } } }),
          awaitingCab: await tx.changeRequest.count({ where: { status: "cab_review" } }),
          next7Days: await tx.changeRequest.count({
            where: { status: { in: ["approved", "scheduled"] }, plannedStart: { gte: now, lt: new Date(now.getTime() + 7 * 86_400_000) } },
          }),
          emergencyThisMonth: await tx.changeRequest.count({ where: { type: "emergency", createdAt: { gte: monthStart } } }),
        }
      : null;

    const requests = can("itsm.request:manage")
      ? await (async () => {
          const open = await tx.serviceRequest.findMany({ where: { status: { in: [...OPEN_REQUEST_STATUSES] } }, select: { id: true, status: true } });
          const ids = open.map((r) => r.id);
          return {
            open: open.length,
            pendingApproval: open.filter((r) => r.status === "pending_approval").length,
            breached: ids.length ? await tx.slaTimer.count({ where: { recordType: "request", recordId: { in: ids }, stoppedAt: null, breached: true } }) : 0,
          };
        })()
      : null;

    const patches = can("itsm.change:read")
      ? {
          open: await tx.patch.count({ where: { status: { in: ["open", "in_progress"] } } }),
          overdue: await tx.patch.count({ where: { status: { in: ["open", "in_progress"] }, targetDate: { lt: today } } }),
          exceptionsPending: await tx.patch.count({ where: { status: { in: ["open", "in_progress"] }, exceptionReason: { not: null }, exceptionApprovedById: null } }),
        }
      : null;

    const cmdb = can("itsm.cmdb:read")
      ? {
          total: await tx.configurationItem.count({ where: { status: { not: "retired" } } }),
          noOwner: await tx.configurationItem.count({ where: { status: { not: "retired" }, ownerId: null } }),
        }
      : null;

    const me = ctx.membershipId;
    const mine = me
      ? {
          incidents: await tx.incident.count({ where: { ...openIncidents, OR: [{ callerId: me }, { createdById: me }, { assigneeId: me }] } }),
          requests: await tx.serviceRequest.count({ where: { status: { in: [...OPEN_REQUEST_STATUSES] }, OR: [{ requesterId: me }, { forId: me }, { assigneeId: me }] } }),
        }
      : { incidents: 0, requests: 0 };

    return { incidents, problems, changes, requests, patches, cmdb, mine };
  });
}
