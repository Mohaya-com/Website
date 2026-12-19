import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdvisorView } from "../view";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("advisor"))("title") };
}

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  return <AdvisorView conversationId={(await params).id} />;
}
