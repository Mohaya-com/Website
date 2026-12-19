import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AdvisorView } from "./view";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("advisor"))("title") };
}

export default async function AdvisorPage({ searchParams }: { searchParams: Promise<{ control?: string }> }) {
  const { control } = await searchParams;
  return <AdvisorView conversationId={null} controlParam={control} />;
}
