import { listNotifications } from "@murshid/core/notifications";
import { Button, cn, EmptyState, PageHeader } from "@murshid/ui";
import { Bell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { markReadAction } from "@/app/(app)/notifications/actions";
import { ActionButton } from "@/components/action-button";
import { pageContext } from "@/lib/context";
import { currentLocale } from "@/lib/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("notifications"))("title") };
}

export default async function NotificationsPage() {
  const { ctx } = await pageContext();
  const t = await getTranslations("notifications");
  const format = await getFormatter();
  const { items, unread } = await listNotifications(ctx, await currentLocale(), { limit: 100 });
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("subtitle")}
        actions={
          <>
            {unread > 0 ? (
              <ActionButton action={markReadAction.bind(null, undefined)} variant="outline">
                {t("markAllRead")}
              </ActionButton>
            ) : null}
            <Button asChild variant="ghost">
              <Link href="/settings/notifications">{t("settings")}</Link>
            </Button>
          </>
        }
      />
      {items.length === 0 ? (
        <EmptyState icon={<Bell />} title={t("empty")} />
      ) : (
        <ol className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
          {items.map((n) => (
            <li key={n.id} className={cn("flex flex-col gap-0.5 px-4 py-3", !n.read && "bg-gold-50/40")}>
              <Link href={n.link} className={cn("text-sm hover:underline", n.read ? "text-navy-900" : "font-semibold text-navy-900")} dir="auto">
                {!n.read ? (
                  <>
                    <span aria-hidden className="me-2 inline-block size-2 rounded-full bg-gold-800" />
                    <span className="sr-only">{t("unread")}: </span>
                  </>
                ) : null}
                {n.title}
              </Link>
              <p className="text-sm text-muted-foreground" dir="auto">
                {n.body}
              </p>
              <p className="text-xs text-muted-foreground">
                {format.dateTime(n.createdAt, { dateStyle: "medium", timeStyle: "short" })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
