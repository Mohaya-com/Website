"use server";
import { updateAiSettings, type AiSettingsInput } from "@murshid/core/ai";
import { runAction, type ActionResult } from "@/lib/action";

export async function updateAiSettingsAction(input: AiSettingsInput): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateAiSettings(ctx, input);
    return null;
  }, ["/admin/ai"]);
}
