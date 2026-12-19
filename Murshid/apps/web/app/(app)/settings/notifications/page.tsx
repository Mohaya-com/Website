import { getNotificationSettings } from "@murshid/core/notifications";
import { Card, CardContent, PageHeader } from "@murshid/ui";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotificationSettingsForm } from "@/components/notifications/settings-form";
import { pageContext } from "@/lib/context";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("notificationSettings"))("title") };
}

export default async function NotificationSettingsPage() {
  const { ctx } = await pageContext();
  const t = await getTranslations("notificationSettings");
  const settings = await getNotificationSettings(ctx);
  return (
    <>
      <PageHeader title={t("title")} description={t("subtitle")} />
      <Card className="max-w-4xl">
        <CardContent className="pt-6">
          <NotificationSettingsForm settings={settings} />
        </CardContent>
      </Card>
    </>
  );
}
