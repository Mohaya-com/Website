import { Button, EmptyState } from "@murshid/ui";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function NotFound() {
  const t = await getTranslations("common");
  return (
    <main className="mx-auto max-w-xl p-10">
      <EmptyState
        title={t("notFoundTitle")}
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard">{t("goHome")}</Link>
          </Button>
        }
      />
    </main>
  );
}
