"use server";
import { deleteConnection, saveConnection, syncNow, testConnection, type IntegrationKind, type SaveConnectionSchema } from "@murshid/core/integrations";
import type { z } from "zod";
import { runAction, type ActionResult } from "@/lib/action";

const PATH = ["/admin/integrations"];

export async function saveConnectionAction(input: z.input<typeof SaveConnectionSchema>): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await saveConnection(ctx, input);
    return null;
  }, PATH);
}

export async function testConnectionAction(kind: IntegrationKind): Promise<ActionResult<{ ok: boolean; code: string; detail: string }>> {
  return runAction((ctx) => testConnection(ctx, kind), PATH);
}

export async function syncNowAction(
  kind: IntegrationKind,
): Promise<ActionResult<{ created: number; updated: number; unchanged: number; failed: number; error: string | null }>> {
  return runAction(async (ctx) => {
    const r = await syncNow(ctx, kind);
    return { created: r.created, updated: r.updated, unchanged: r.unchanged, failed: r.failed, error: r.error };
  }, PATH);
}

export async function deleteConnectionAction(kind: IntegrationKind): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await deleteConnection(ctx, kind);
    return null;
  }, PATH);
}
