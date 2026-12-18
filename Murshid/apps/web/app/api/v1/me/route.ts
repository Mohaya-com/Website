import { apiRoute } from "@/lib/api";

export const dynamic = "force-dynamic";

/** The caller's identity and effective permissions in the selected tenant. */
export const GET = apiRoute(async (_req, ctx) => ({
  userId: ctx.userId,
  tenant: ctx.tenant,
  actorType: ctx.actorType,
  breakGlass: ctx.breakGlassGrantId !== null,
  privileged: ctx.privileged,
  assignments: ctx.subject.assignments.map((a) => ({
    roleKey: a.roleKey,
    scopeType: a.scopeType,
    scopeId: a.scopeId,
    permissions: a.permissions,
  })),
}));
