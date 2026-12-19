"use server";
import { ask, controlBestPractice, deleteConversation, type BestPracticeView, type MessageView } from "@murshid/core/advisor";
import { isLocale } from "@murshid/shared";
import { runAction, type ActionResult } from "@/lib/action";

export async function askAction(input: {
  conversationId: string | null;
  question: string;
  controlId: string | null;
  locale: string;
}): Promise<ActionResult<{ conversationId: string; message: MessageView }>> {
  return runAction(
    (ctx) => ask(ctx, { ...input, locale: isLocale(input.locale) ? input.locale : "ar" }),
    ["/advisor"],
  );
}

export async function deleteConversationAction(conversationId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await deleteConversation(ctx, conversationId);
    return null;
  }, ["/advisor"]);
}

export async function bestPracticeAction(controlId: string, locale: string): Promise<ActionResult<BestPracticeView>> {
  return runAction((ctx) => controlBestPractice(ctx, controlId, isLocale(locale) ? locale : "ar"));
}
