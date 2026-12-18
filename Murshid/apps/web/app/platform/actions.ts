"use server";
import { toErrorResponse } from "@murshid/core";
import { openBreakGlass } from "@murshid/core/platform";
import { ZodError } from "zod";
import { currentSession, requestMeta } from "@/lib/context";

export async function openBreakGlassAction(input: {
  tenantId: string;
  reason: string;
  minutes: number;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const session = await currentSession();
  if (!session) return { ok: false, message: "Sign-in required" };
  const meta = await requestMeta();
  try {
    await openBreakGlass(session.userId, input, { requestId: meta.requestId, clientIp: meta.clientIp });
    return { ok: true };
  } catch (error) {
    if (error instanceof ZodError)
      return { ok: false, message: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
    const { status, body } = toErrorResponse(error);
    if (status === 500) {
      const pg = error instanceof Error ? error.message : "";
      // Database guards (not a platform admin, reason too short, duration bounds) raise check violations.
      if (/break-glass|platform admin|reason|minutes/i.test(pg))
        return { ok: false, message: pg.split("\n")[0]!.slice(0, 300) };
    }
    return { ok: false, message: body.error.message };
  }
}
