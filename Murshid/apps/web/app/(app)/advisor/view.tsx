import { aiStatus } from "@murshid/core/ai";
import { controlFocusLabel, getConversation, listConversations } from "@murshid/core/advisor";
import { NotFoundError } from "@murshid/core";
import { Button, PageHeader } from "@murshid/ui";
import { Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActionButton } from "@/components/action-button";
import { AdvisorChat } from "@/components/advisor/chat";
import { deleteConversationAction } from "./actions";
import { AiStatusNote } from "@/components/ai/ai-status-note";
import { requirePage } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

const UUID = /^[0-9a-f-]{36}$/i;

/** Shared by /advisor and /advisor/[id]. */
export async function AdvisorView({ conversationId, controlParam }: { conversationId: string | null; controlParam?: string }) {
  const { ctx } = await requirePage("advisor:use");
  const t = await getTranslations("advisor");
  const format = await getFormatter();
  const conversations = await listConversations(ctx);
  let conversation: Awaited<ReturnType<typeof getConversation>> | null = null;
  if (conversationId) {
    if (!UUID.test(conversationId)) notFound();
    try {
      conversation = await getConversation(ctx, conversationId);
    } catch (e) {
      if (e instanceof NotFoundError) notFound();
      throw e;
    }
  }
  const controlId = conversation?.controlId ?? (controlParam && UUID.test(controlParam) ? controlParam : null);
  const focus = controlId ? await controlFocusLabel(ctx, controlId, await currentLocale()) : null;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            {conversationId ? (
              <ActionButton
                action={deleteConversationAction.bind(null, conversationId)}
                variant="ghost"
                confirmText={t("deleteConfirm")}
                navigateTo="/advisor"
              >
                {t("delete")}
              </ActionButton>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/advisor">
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          </>
        }
      />
      <div className="mb-4">
        <AiStatusNote ctx={ctx} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label={t("history")} className="flex flex-col gap-1">
          <h2 className="px-2 text-xs font-semibold text-muted-foreground">{t("history")}</h2>
          {conversations.length === 0 ? <p className="px-2 text-sm text-muted-foreground">{t("noHistory")}</p> : null}
          <ul className="flex flex-col gap-1">
            {conversations.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/advisor/${c.id}`}
                  aria-current={c.id === conversationId ? "page" : undefined}
                  className="flex flex-col rounded-md px-2 py-1.5 text-sm hover:bg-muted aria-[current=page]:bg-navy-100"
                >
                  <span className="line-clamp-2">{c.title}</span>
                  <span className="text-xs text-muted-foreground">{format.relativeTime(c.updatedAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <AdvisorChat
          key={conversationId ?? "new"}
          conversationId={conversationId}
          messages={conversation?.messages ?? []}
          controlId={controlId}
          controlLabel={focus}
          available={aiStatus(ctx).available}
        />
      </div>
    </>
  );
}
