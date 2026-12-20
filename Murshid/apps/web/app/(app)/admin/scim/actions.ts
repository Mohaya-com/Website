"use server";
import { createScimToken, revokeScimToken } from "@murshid/core/scim";
import { runAction, type ActionResult } from "@/lib/action";

const PATH = ["/admin/scim"];

/** Returns the new token once; only its hash is kept. */
export async function createScimTokenAction(name: string): Promise<ActionResult<{ token: string }>> {
  return runAction(async (ctx) => ({ token: (await createScimToken(ctx, { name })).token }), PATH);
}

export async function revokeScimTokenAction(id: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await revokeScimToken(ctx, id);
    return null;
  }, PATH);
}
