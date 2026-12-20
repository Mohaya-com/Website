import "server-only";
import { config, logger } from "@murshid/core";
import { authenticateScim, ScimError, type ScimCaller } from "@murshid/core/scim";
import { newId } from "@murshid/shared";
import type { NextRequest } from "next/server";

const SCIM_TYPE = "application/scim+json";

export function scimBaseUrl(): string {
  return `${config().APP_URL.replace(/\/$/, "")}/api/scim/v2`;
}

export function scimJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": SCIM_TYPE, "cache-control": "no-store", ...extra } });
}

/** Reads a JSON body; SCIM clients send application/scim+json, which `req.json()` also parses. */
export async function scimBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ScimError(400, "The body is not valid JSON", "invalidSyntax");
  }
}

/**
 * Wraps a SCIM route: authenticates the bearer token (no session, no cookies), runs the handler
 * and answers errors in the SCIM error format. These routes sit outside the session-based API.
 */
export function scimRoute<P = Record<string, string>>(
  handler: (req: NextRequest, caller: ScimCaller, params: P) => Promise<Response>,
) {
  return async (req: NextRequest, route: { params: Promise<P> }) => {
    const requestId = req.headers.get("x-request-id") ?? newId();
    try {
      const caller = await authenticateScim(req.headers.get("authorization"), requestId);
      const res = await handler(req, caller, await route.params);
      res.headers.set("x-request-id", requestId);
      return res;
    } catch (error) {
      if (error instanceof ScimError) {
        return scimJson(error.body(), error.status, {
          "x-request-id": requestId,
          ...(error.status === 401 ? { "www-authenticate": 'Bearer realm="murshid-scim"' } : {}),
        });
      }
      logger().error({ err: error, requestId, path: req.nextUrl.pathname }, "scim error");
      return scimJson(new ScimError(500, "Internal error").body(), 500, { "x-request-id": requestId });
    }
  };
}
