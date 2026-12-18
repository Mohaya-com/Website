import "server-only";
import {
  listUserTenants,
  resolveContext,
  toErrorResponse,
  UnauthenticatedError,
  type RequestContext,
} from "@murshid/core";
import { getAuthSession } from "@murshid/core/auth";
import { logger } from "@murshid/core";
import { newId } from "@murshid/shared";
import { NextResponse, type NextRequest } from "next/server";
import { TENANT_COOKIE } from "./context";

/**
 * Wraps a versioned API route: authenticates, resolves the tenant (X-Tenant-Id header or the
 * tenant cookie), runs the handler and maps errors to JSON. Every response carries a request id.
 */
export function apiRoute<P = Record<string, string>>(
  handler: (req: NextRequest, ctx: RequestContext, params: P) => Promise<unknown>,
) {
  return async (req: NextRequest, route: { params: Promise<P> }) => {
    const requestId = req.headers.get("x-request-id") ?? newId();
    try {
      const session = await getAuthSession(req.headers);
      if (!session) throw new UnauthenticatedError();
      const tenants = await listUserTenants(session.userId);
      const tenantId =
        req.headers.get("x-tenant-id") ??
        req.cookies.get(TENANT_COOKIE)?.value ??
        (tenants.length === 1 ? tenants[0]!.tenantId : null);
      const ctx = tenantId
        ? await resolveContext({
            userId: session.userId,
            tenantId,
            requestId,
            clientIp: req.headers.get("x-forwarded-for"),
            userAgent: req.headers.get("user-agent"),
          })
        : null;
      if (!ctx)
        return NextResponse.json(
          { error: { code: "no_tenant", message: "No accessible tenant selected" } },
          { status: 403, headers: { "x-request-id": requestId } },
        );
      const data = await handler(req, ctx, await route.params);
      return NextResponse.json(
        { data },
        { headers: { "x-request-id": requestId, "cache-control": "no-store" } },
      );
    } catch (error) {
      const { status, body } = toErrorResponse(error);
      if (status >= 500) logger().error({ err: error, requestId, path: req.nextUrl.pathname }, "api error");
      return NextResponse.json(body, { status, headers: { "x-request-id": requestId } });
    }
  };
}
