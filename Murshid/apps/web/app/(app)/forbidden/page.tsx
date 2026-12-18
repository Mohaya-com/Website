import { Button, EmptyState } from "@murshid/ui";
import { Lock } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function Forbidden() {
  const t = await getTranslations("common");
  return (
    <EmptyState
      icon={<Lock />}
      title={t("forbiddenTitle")}
      description={t("forbiddenBody")}
      action={
        <Button asChild variant="outline">
          <Link href="/dashboard">{t("goHome")}</Link>
        </Button>
      }
    />
  );
}
