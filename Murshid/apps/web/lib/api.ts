import "server-only";
import {
  listUserTenants,
  RateLimitedError,
  resolveContext,
  toErrorResponse,
  UnauthenticatedError,
  type RequestContext,
} from "@murshid/core";
import { enforceRequestLimit, getAuthSession } from "@murshid/core/auth";
import { logger } from "@murshid/core";
import { newId } from "@murshid/shared";
import { NextResponse, type NextRequest } from "next/server";
import { TENANT_COOKIE } from "./context";

/**
 * Authenticates the request and resolves its tenant (X-Tenant-Id header or the tenant cookie).
 * Returns null when the user has no accessible tenant selected.
 */
async function apiContext(req: NextRequest, requestId: string): Promise<RequestContext | null> {
  const session = await getAuthSession(req.headers);
  if (!session) throw new UnauthenticatedError();
  const tenants = await listUserTenants(session.userId);
  const tenantId =
    req.headers.get("x-tenant-id") ?? req.cookies.get(TENANT_COOKIE)?.value ?? (tenants.length === 1 ? tenants[0]!.tenantId : null);
  return tenantId
    ? resolveContext({
        userId: session.userId,
        tenantId,
        requestId,
        clientIp: req.headers.get("x-forwarded-for"),
        userAgent: req.headers.get("user-agent"),
      })
    : null;
}

function noTenant(requestId: string) {
  return NextResponse.json(
    { error: { code: "no_tenant", message: "No accessible tenant selected" } },
    { status: 403, headers: { "x-request-id": requestId } },
  );
}

function errorResponse(error: unknown, req: NextRequest, requestId: string) {
  const { status, body } = toErrorResponse(error);
  if (status >= 500) logger().error({ err: error, requestId, path: req.nextUrl.pathname }, "api error");
  const headers: Record<string, string> = { "x-request-id": requestId };
  if (error instanceof RateLimitedError) headers["retry-after"] = String(error.retryAfterSeconds);
  return NextResponse.json(body, { status, headers });
}

/**
 * Wraps a versioned API route: authenticates, resolves the tenant, runs the handler and maps
 * errors to JSON. Every response carries a request id.
 */
export function apiRoute<P = Record<string, string>>(
  handler: (req: NextRequest, ctx: RequestContext, params: P) => Promise<unknown>,
) {
  return async (req: NextRequest, route: { params: Promise<P> }) => {
    const requestId = req.headers.get("x-request-id") ?? newId();
    try {
      const ctx = await apiContext(req, requestId);
      if (!ctx) return noTenant(requestId);
      await enforceRequestLimit(ctx);
      const data = await handler(req, ctx, await route.params);
      return NextResponse.json({ data }, { headers: { "x-request-id": requestId, "cache-control": "no-store" } });
    } catch (error) {
      return errorResponse(error, req, requestId);
    }
  };
}

/**
 * Like `apiRoute`, for handlers that build their own response (file downloads, event streams).
 * Errors thrown before the response is returned are still mapped to JSON.
 */
export function apiRawRoute<P = Record<string, string>>(
  handler: (req: NextRequest, ctx: RequestContext, params: P, requestId: string) => Promise<Response>,
) {
  return async (req: NextRequest, route: { params: Promise<P> }) => {
    const requestId = req.headers.get("x-request-id") ?? newId();
    try {
      const ctx = await apiContext(req, requestId);
      if (!ctx) return noTenant(requestId);
      await enforceRequestLimit(ctx);
      const response = await handler(req, ctx, await route.params, requestId);
      response.headers.set("x-request-id", requestId);
      return response;
    } catch (error) {
      return errorResponse(error, req, requestId);
    }
  };
}
