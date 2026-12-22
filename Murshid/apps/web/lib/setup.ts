import "server-only";
import type { RequestContext } from "@murshid/core";
import { needsSetup } from "@murshid/core/onboarding";
import { cookies } from "next/headers";

/** Set by «Continue later» for the browser session: the tenant whose wizard can wait. */
export const SETUP_LATER_COOKIE = "TIRYAQ_SETUP_LATER";

/** Whether the dashboard should send this person to /setup (ADR 0031). */
export async function shouldOpenSetup(ctx: RequestContext): Promise<boolean> {
  if (!needsSetup(ctx)) return false;
  return (await cookies()).get(SETUP_LATER_COOKIE)?.value !== ctx.tenantId;
}
