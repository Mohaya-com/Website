// Deno-only: common request handling (CORS preflight, JSON parsing, error masking).
import { clientIp, corsHeaders, json, type HandlerResult } from "./http.ts";
import { config } from "./env.ts";

export function serve(handler: (body: unknown, req: Request, ip: string) => Promise<HandlerResult>) {
  Deno.serve(async (req) => {
    const cors = corsHeaders(req.headers.get("origin"), config.allowedOrigins());
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return json({ status: 405, body: { error: "METHOD_NOT_ALLOWED" } }, cors);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ status: 400, body: { error: "INVALID_JSON" } }, cors);
    }
    try {
      return json(await handler(body, req, clientIp(req)), cors);
    } catch (e) {
      // Log only the error class/message — never the request body (passwords, identity numbers).
      console.error("handler error:", e instanceof Error ? e.message : "unknown");
      return json({ status: 500, body: { error: "INTERNAL_ERROR" } }, cors);
    }
  });
}
