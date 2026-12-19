import { subscribeLive, unreadCount } from "@murshid/core/notifications";
import { apiRawRoute } from "@/lib/api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEARTBEAT_MS = 25_000;

/**
 * Server-Sent Events: the unread count now, then again whenever a notification arrives for the
 * caller (published by the worker over Redis). A comment line every 25 s keeps proxies open.
 */
export const GET = apiRawRoute(async (req, ctx) => {
  const membershipId = ctx.membershipId;
  const encoder = new TextEncoder();
  const initial = await unreadCount(ctx);
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      send(`retry: 10000\nevent: unread\ndata: ${JSON.stringify({ unread: initial })}\n\n`);
      const unsubscribe = membershipId
        ? subscribeLive(membershipId, (event) => send(`event: unread\ndata: ${JSON.stringify({ unread: event.unread })}\n\n`))
        : () => {};
      const heartbeat = setInterval(() => send(": keep-alive\n\n"), HEARTBEAT_MS);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
        cleanup = () => {};
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
});
