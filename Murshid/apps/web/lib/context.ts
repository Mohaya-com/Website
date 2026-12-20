import "server-only";
import { checkTenantIdle, getAuthSession, type AuthSession } from "@murshid/core/auth";
import {
  AppError,
  config,
  hasPermission,
  isPlatformAdmin,
  listUserTenants,
  resolveContext,
  UnauthenticatedError,
  type RequestContext,
  type TenantChoice,
} from "@murshid/core";
import { newId, type Permission } from "@murshid/shared";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

export const TENANT_COOKIE = "murshid_tenant";

export interface PageContext {
  session: AuthSession;
  ctx: RequestContext;
  tenants: TenantChoice[];
  platformAdmin: boolean;
}

export const requestMeta = cache(async () => {
  const h = await headers();
  return {
    requestId: h.get("x-request-id") ?? newId(),
    clientIp: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent"),
    headers: h,
  };
});

/** The signed-in session, or null. */
export const currentSession = cache(async (): Promise<AuthSession | null> => {
  const { headers: h } = await requestMeta();
  return getAuthSession(new Headers(h));
});

/** Session + tenant context for a signed-in page; redirects when either is missing. Cached per request. */
export const pageContext = cache(async (): Promise<PageContext> => {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const meta = await requestMeta();
  const tenants = await listUserTenants(session.userId);
  const platformAdmin = await isPlatformAdmin(session.userId);
  const wanted = (await cookies()).get(TENANT_COOKIE)?.value;
  const tenantId = wanted ?? (tenants.length === 1 ? tenants[0]!.tenantId : undefined);
  if (!tenantId) redirect(platformAdmin && tenants.length === 0 ? "/platform/tenants" : "/select-tenant");
  const ctx = await resolveContext({
    userId: session.userId,
    tenantId,
    requestId: meta.requestId,
    clientIp: meta.clientIp,
    userAgent: meta.userAgent,
  });
  if (!ctx) redirect("/select-tenant?invalid=1");
  if (!(await checkTenantIdle(session, ctx.settings.session.idleMinutes, ctx.tenantId)))
    redirect("/sign-in?expired=1");
  if (config().MFA_REQUIRED_FOR_PRIVILEGED && ctx.privileged && !session.user.twoFactorEnabled)
    redirect("/mfa/setup?required=1");
  return { session, ctx, tenants, platformAdmin };
});

/**
 * For pages that need a permission: renders the 403 page when it is missing. By default a grant
 * in any scope will do (the page then filters by scope). Pass `{ tenantWide: true }` when the
 * page's services check the permission tenant-wide, as ITSM and KPI services do: a role scoped
 * to one domain that carries the permission must not reach a page whose service then refuses.
 */
export async function requirePage(permission: Permission, opts: { tenantWide?: boolean } = {}): Promise<PageContext> {
  const page = await pageContext();
  const allowed = opts.tenantWide
    ? hasPermission(page.ctx, permission)
    : page.ctx.subject.assignments.some((a) => a.permissions.includes(permission));
  if (!allowed) redirect("/forbidden");
  return page;
}

/**
 * Context for server actions: the same checks as pageContext (tenant membership, tenant idle
 * timeout, MFA for privileged roles), but it throws instead of redirecting.
 */
export async function actionContext(): Promise<RequestContext> {
  const session = await currentSession();
  if (!session) throw new UnauthenticatedError();
  const meta = await requestMeta();
  const wanted = (await cookies()).get(TENANT_COOKIE)?.value;
  const tenants = wanted ? null : await listUserTenants(session.userId);
  const tenantId = wanted ?? (tenants?.length === 1 ? tenants[0]!.tenantId : undefined);
  if (!tenantId) throw new AppError("no_tenant", 403, "No tenant selected");
  const ctx = await resolveContext({
    userId: session.userId,
    tenantId,
    requestId: meta.requestId,
    clientIp: meta.clientIp,
    userAgent: meta.userAgent,
  });
  if (!ctx) throw new AppError("no_tenant", 403, "No access to this tenant");
  if (!(await checkTenantIdle(session, ctx.settings.session.idleMinutes, ctx.tenantId)))
    throw new UnauthenticatedError();
  if (config().MFA_REQUIRED_FOR_PRIVILEGED && ctx.privileged && !session.user.twoFactorEnabled)
    throw new AppError("mfa_required", 403, "Two-step verification is required for this role");
  return ctx;
}
