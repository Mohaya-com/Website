"use server";
import { sendMyDigest } from "@murshid/core/digest";
import { markRead, updateNotificationSettings, type NotificationSettingsSchema } from "@murshid/core/notifications";
import type { z } from "zod";
import { runAction, type ActionResult } from "@/lib/action";

export async function markReadAction(ids?: string[]): Promise<ActionResult<number>> {
  return runAction((ctx) => markRead(ctx, ids), ["/notifications"]);
}

export async function saveNotificationSettingsAction(input: z.input<typeof NotificationSettingsSchema>): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateNotificationSettings(ctx, input);
    return null;
  }, ["/settings/notifications"]);
}

export async function sendDigestPreviewAction(): Promise<ActionResult<"sent" | "already_sent" | "skipped" | "failed">> {
  return runAction((ctx) => sendMyDigest(ctx));
}
