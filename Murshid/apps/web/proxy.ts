import { NextResponse, type NextRequest } from "next/server";

const REQUEST_ID = /^[A-Za-z0-9._:-]{8,128}$/;
const DEV = process.env.NODE_ENV !== "production";

/**
 * The Content-Security-Policy, with a fresh nonce per request (PLAN 6.4). Next.js reads the nonce
 * from the request's policy and puts it on its own scripts, so no other script can run: no inline
 * script, no script from another origin. Styles allow inline attributes (charts and the calendar
 * position things with style=""), which can't run code. Development adds 'unsafe-eval' for React's
 * debugging tools.
 */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${DEV ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Gives every request an id (kept from a trusted upstream proxy when well-formed) that the
 * audit log, logs and error responses carry, and a nonce-based Content-Security-Policy.
 */
export function proxy(request: NextRequest) {
  const incoming = request.headers.get("x-request-id");
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const policy = contentSecurityPolicy(nonce);
  const headers = new Headers(request.headers);
  headers.set("x-request-id", requestId);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("x-request-id", requestId);
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
