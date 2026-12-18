import { Badge } from "@murshid/ui";
import { getTranslations } from "next-intl/server";

/** Marks text that is not (yet) the official regulatory wording. Official text shows no badge. */
export async function TextStatusBadge({ status }: { status: "official" | "working" | "pending" }) {
  if (status === "official") return null;
  const t = await getTranslations("common");
  return status === "pending" ? (
    <Badge variant="warning">{t("pendingText")}</Badge>
  ) : (
    <Badge variant="muted">{t("workingText")}</Badge>
  );
}
